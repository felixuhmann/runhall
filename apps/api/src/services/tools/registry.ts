import type { ToolSet } from "ai";
import type { ToolRule } from "@company/shared";
import { CLEARED, isLeftOut } from "../../domain/remember.ts";
import { effectiveRule } from "../../domain/tool-rule.ts";
import type { Grant, Place, SavedRule } from "../../domain/tool-rule.ts";
import { enterAs } from "../gate.ts";
import { agentTools } from "./agents.ts";
import { flagTools } from "./flag.ts";
import { organizeTools } from "./organize.ts";
import { learningTools } from "./learning.ts";
import { pageTools } from "./pages.ts";
import { peopleTools } from "./people.ts";
import { skillTools } from "./skills.ts";
import { threadTools } from "./threads.ts";
import type { RunContext, ToolSpec } from "./tool.ts";
import { writingTools } from "./writing.ts";

/** Tools that come from one place and share the rule that holds until an editor chooses another. */
interface Family {
  /** The server of a connection. Null for the tools of Runhall. */
  serverId: string | null;
  rule: ToolRule;
  tools: Record<string, ToolSpec>;
}

/** What rules are saved under. Two servers can have a tool of the same name. */
export const ruleKey = (serverId: string | null, name: string) =>
  serverId === null ? name : `${serverId}/${name}`;

const tools = new Map<string, { spec: ToolSpec; rule: ToolRule; key: string }>();

export function registerFamily({ serverId, rule, tools: own }: Family) {
  for (const [name, spec] of Object.entries(own)) {
    if (tools.has(name)) {
      throw new Error("Duplicate tool " + name);
    }
    tools.set(name, { spec, rule, key: ruleKey(serverId, name) });
  }
}

registerFamily({
  serverId: null,
  rule: "on",
  tools: { ...pageTools, ...agentTools, ...writingTools, ...peopleTools, ...organizeTools, ...flagTools, ...skillTools, ...learningTools },
});

/** The tools of an agent whose rule people can change, with the rule that holds until they do. */
export const changeableTools = () =>
  [...tools.values()].flatMap(({ spec: { effect, setting }, rule, key }) =>
    setting ? [{ key, rule, isRead: effect === "read", ...setting }] : [],
  );

interface Saved {
  rules: ReadonlyArray<SavedRule>;
  grants: ReadonlyArray<Grant>;
}

/** The key of a tool and what its editors chose for it. Null when there is nothing to choose. */
export function settingOf(rules: Saved["rules"], name: string) {
  const found = tools.get(name);
  return found?.spec.setting
    ? {
        key: found.key,
        title: found.spec.setting.title,
        rule: rules.find(({ tool }) => tool === found.key)?.rule ?? found.rule,
      }
    : null;
}

export function ruleOf({ rules, grants }: Saved, name: string, place: Place): ToolRule {
  const own = settingOf(rules, name);
  if (!own) {
    return tools.has(name) ? "on" : "off";
  }
  return effectiveRule(
    own.rule,
    grants.filter(({ tool }) => tool === own.key),
    place,
  );
}

/** A tool that is switched off stays out, so that the model does not plan with it. */
export function toolsFor(
  context: RunContext,
  { saved, place }: { saved: Saved; place: Place },
): ToolSet {
  const offered: ToolSet = {};
  /** Someone can switch it off while the model writes. */
  const isSwitchedOff = async (name: string) => {
    const { runtime, job, reader, agentId } = context;
    return (
      agentId !== null &&
      (await enterAs(
        runtime.database,
        job.workspaceId,
        reader,
        async ({ records }) =>
          settingOf((await records.toolRules.of(agentId)).rules, name)?.rule === "off",
      ))
    );
  };
  for (const [name, { spec }] of tools) {
    if (spec.offered(context) && ruleOf(saved, name, place) !== "off") {
      offered[name] =
        spec.effect === "read" ? spec.tool(context, () => isSwitchedOff(name)) : spec.tool;
    }
  }
  return offered;
}

export function prepareWrite(context: RunContext, name: string, input: unknown) {
  if (isLeftOut(name, input)) {
    return {
      exclusive: false,
      into: null,
      agentIds: [],
      savesAgent: false,
      card: null,
      run: async () => CLEARED,
    };
  }
  const spec = tools.get(name)?.spec;
  return spec && spec.effect !== "read" && spec.offered(context) ? spec.prepare(input) : null;
}
