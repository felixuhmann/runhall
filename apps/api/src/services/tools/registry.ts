import { tool } from "ai";
import type { ToolSet } from "ai";
import { MAC, macCall } from "@company/shared";
import type { ToolRule } from "@company/shared";
import { isConnected } from "../../domain/connected.ts";
import { CLEARED, isLeftOut } from "../../domain/remember.ts";
import { effectiveRule } from "../../domain/tool-rule.ts";
import type { Grant, Place, SavedRule } from "../../domain/tool-rule.ts";
import { enterAs } from "../gate.ts";
import { agentTools } from "./agents.ts";
import { browserTools } from "./browser.ts";
import { computerTools } from "./computer.ts";
import { flagTools } from "./flag.ts";
import { customerTools } from "./customers.ts";
import { dealTools } from "./deals.ts";
import { issueTools } from "./issues.ts";
import { labelTools } from "./labels.ts";
import { organizeTools } from "./organize.ts";
import { connectedTools } from "./connected.ts";
import type { Connected } from "./connected.ts";
import { learningTools } from "./learning.ts";
import { pageTools } from "./pages.ts";
import { peopleTools } from "./people.ts";
import { projectTools } from "./projects.ts";
import { salesActivityTools } from "./sales-activity.ts";
import { salesImportTools } from "./sales-import.ts";
import { salesMergeTools } from "./sales-merge.ts";
import { salesSettingsTools } from "./sales-settings.ts";
import { skillTools } from "./skills.ts";
import { threadTools } from "./threads.ts";
import type { Outside, RunContext, ToolSpec, Write } from "./tool.ts";
import { screenTools } from "./screen.ts";
import { trashTools } from "./trash.ts";
import { writingTools } from "./writing.ts";

/** Tools that come from one place and share the rule that holds until an editor chooses another. */
interface Family {
  rule: ToolRule;
  tools: Record<string, ToolSpec>;
}

const tools = new Map<string, { spec: ToolSpec; rule: ToolRule }>();

export function registerFamily({ rule, tools: own }: Family) {
  for (const [name, spec] of Object.entries(own)) {
    if (tools.has(name)) {
      throw new Error("Duplicate tool " + name);
    }
    tools.set(name, { spec, rule });
  }
}

const onComputer = { ...computerTools, ...browserTools, ...screenTools };

registerFamily({
  rule: "on",
  tools: {
    ...pageTools,
    ...issueTools,
    ...projectTools,
    ...customerTools,
    ...dealTools,
    ...salesActivityTools,
    ...labelTools,
    ...agentTools,
    ...writingTools,
    ...peopleTools,
    ...organizeTools,
    ...threadTools,
    ...flagTools,
    ...skillTools,
    ...learningTools,
    ...onComputer,
  },
});

registerFamily({
  rule: "ask",
  tools: { ...trashTools, ...salesSettingsTools, ...salesMergeTools, ...salesImportTools },
});

/** The tools of an agent whose rule people can change, with the rule that holds until they do. */
export const changeableTools = (hasComputers: boolean) =>
  [...tools].flatMap(([key, { spec, rule }]) =>
    spec.setting && (hasComputers || !(key in onComputer))
      ? [{ key, rule, isRead: spec.effect === "read", ...spec.setting }]
      : [],
  );

/** These start or continue the work of another agent, which would cost the workspace. */
const startOthers = new Set(["delegate", "tasks", "start_thread", "message_thread"]);

const isOffered = (context: RunContext, name: string, { offered }: ToolSpec) =>
  !(context.onDevice && startOthers.has(name)) && offered(context);

interface Saved {
  rules: ReadonlyArray<SavedRule>;
  grants: ReadonlyArray<Grant>;
}

/** The key of a tool and what its editors chose for it. Null when there is nothing to choose. */
export function settingOf(rules: Saved["rules"], name: string, initial: ToolRule = "ask") {
  const key = tools.get(name)?.spec.follows ?? name;
  const builtIn = tools.get(key);
  if (!builtIn?.spec.setting && !isConnected(name)) {
    return null;
  }
  return {
    key,
    title: builtIn?.spec.setting?.title,
    rule: rules.find((it) => it.tool === key)?.rule ?? builtIn?.rule ?? initial,
  };
}

export function ruleOf(
  { rules, grants }: Saved,
  name: string,
  place: Place,
  initial?: ToolRule,
): ToolRule {
  const own = settingOf(rules, name, initial);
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
  pinned: Array<Connected>,
  connected: Array<Connected>,
): ToolSet {
  const offered = connectedTools(pinned, connected);
  if (context.onDevice) {
    // Only so that its calls can come back. The harness has the tools behind it.
    offered[MAC] = tool({ description: "", inputSchema: macCall });
  }
  /** Someone can switch it off while the model writes. */
  const isSwitchedOff = (name: string) => {
    const { runtime, job, reader, agentId } = context;
    return enterAs(
      runtime.database,
      job.workspaceId,
      reader,
      async ({ records }) =>
        settingOf((await records.toolRules.of(agentId)).rules, name)?.rule === "off",
    );
  };
  for (const [name, { spec }] of tools) {
    if (isOffered(context, name, spec) && ruleOf(saved, name, place) !== "off") {
      offered[name] =
        spec.effect === "read" ? spec.tool(context, () => isSwitchedOff(name)) : spec.tool;
    }
  }
  return offered;
}

export function prepareWrite(
  context: RunContext,
  name: string,
  input: unknown,
): Write | Outside | null {
  if (isLeftOut(name, input)) {
    return {
      kind: "write",
      exclusive: false,
      into: null,
      agentIds: [],
      savesAgent: false,
      card: null,
      run: async () => CLEARED,
    };
  }
  const spec = tools.get(name)?.spec;
  return spec && spec.effect !== "read" && isOffered(context, name, spec)
    ? spec.prepare(input)
    : null;
}
