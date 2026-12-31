import { MAC, macCall } from "@company/shared";
import type { ToolRule } from "@company/shared";
import { tool } from "ai";
import type { ToolSet } from "ai";
import { enterAs } from "../../database/gate.ts";
import { CLEARED, isLeftOut } from "../agents/notes.rules.ts";
import { isConnected } from "../connections/connected-tools.rules.ts";
import { connectedTools } from "../connections/connected-tools.service.ts";
import type { Connected } from "../connections/connected-tools.service.ts";
import type { Outside, RunContext, ToolSpec, Write } from "./tool.ts";
import { effectiveRule } from "./tools.rules.ts";
import type { Grant, Place, SavedRule } from "./tools.rules.ts";

/** Tools that share the rule that holds until an editor chooses another. */
export interface Family {
  rule: ToolRule;
  /** Whether an agent has them only where there are computers for agents. */
  needsComputer?: true;
  tools: Record<string, ToolSpec>;
}

/** Every tool that Runhall itself brings, by its name and in the order in which a model gets them. */
export type AgentTools = ReadonlyMap<
  string,
  Pick<Family, "rule" | "needsComputer"> & { spec: ToolSpec }
>;

export function toolsIn(families: Array<Family>): AgentTools {
  const tools = new Map<string, Pick<Family, "rule" | "needsComputer"> & { spec: ToolSpec }>();
  for (const { tools: own, ...shared } of families) {
    for (const [name, spec] of Object.entries(own)) {
      if (tools.has(name)) {
        throw new Error("Duplicate tool " + name);
      }
      tools.set(name, { spec, ...shared });
    }
  }
  return tools;
}

/** The tools of an agent whose rule people can change, with the rule that holds until they do. */
export const changeableTools = (tools: AgentTools, hasComputers: boolean) =>
  [...tools].flatMap(([key, { spec, rule, needsComputer }]) =>
    spec.setting && (hasComputers || !needsComputer)
      ? [{ key, rule, isRead: spec.effect === "read", ...spec.setting }]
      : [],
  );

interface Saved {
  rules: ReadonlyArray<SavedRule>;
  grants: ReadonlyArray<Grant>;
}

/** The key of a tool and what its editors chose for it. Null when there is nothing to choose. */
export function settingOf(
  tools: AgentTools,
  rules: Saved["rules"],
  name: string,
  initial: ToolRule = "ask",
) {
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
  tools: AgentTools,
  { rules, grants }: Saved,
  name: string,
  place: Place,
  initial?: ToolRule,
): ToolRule {
  const own = settingOf(tools, rules, name, initial);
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
  const { tools } = context.runtime;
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
        settingOf(tools, (await records.toolRules.of(agentId)).rules, name)?.rule === "off",
    );
  };
  for (const [name, { spec }] of tools) {
    if (spec.offered(context) && ruleOf(tools, saved, name, place) !== "off") {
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
  const spec = context.runtime.tools.get(name)?.spec;
  return spec && spec.effect !== "read" && spec.offered(context) ? spec.prepare(input) : null;
}
