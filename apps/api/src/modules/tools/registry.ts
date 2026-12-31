import { MAC, macCall } from "@company/shared";
import type { ToolRule } from "@company/shared";
import { tool } from "ai";
import type { ToolSet } from "ai";
import { enterAs } from "../../database/gate.ts";
import { CLEARED, isLeftOut } from "../agents/notes.rules.ts";
import { agentTools } from "../agents/tools/delegate.ts";
import { browserTools } from "../computers/tools/browser-act.ts";
import { computerTools } from "../computers/tools/run-command.ts";
import { screenTools } from "../computers/tools/screen-act.ts";
import { isConnected } from "../connections/connected-tools.rules.ts";
import { connectedTools } from "../connections/connected-tools.service.ts";
import type { Connected } from "../connections/connected-tools.service.ts";
import { customerTools } from "../customers/tools/change-customer.ts";
import { salesMergeTools } from "../customers/tools/merge-customers.ts";
import { dealTools } from "../deals/tools/change-deal.ts";
import { closingTools } from "../deals/tools/close-deal.ts";
import { salesReportTools } from "../deals/tools/read-sales-report.ts";
import { issueTools } from "../issues/tools/change-issue.ts";
import { labelTools } from "../issues/tools/create-label.ts";
import { learningTools } from "../learning/tools/change-skill.ts";
import { pageTools } from "../pages/tools/search-pages.ts";
import { writingTools } from "../pages/tools/write-page.ts";
import { projectTools } from "../projects/tools/change-project.ts";
import { routineTools } from "../routines/tools/save-routine.ts";
import { peopleTools } from "../runs/tools/ask-person.ts";
import { salesActivityTools } from "../sales-activity/tools/log-activity.ts";
import { salesSettingsTools } from "../sales-fields/tools/change-sales-settings.ts";
import { salesImportTools } from "../sales-import/tools/import-customers.ts";
import { skillTools } from "../skills/tools/load-skill.ts";
import { flagTools } from "../threads/tools/flag-result.ts";
import { threadTools } from "../threads/tools/message-thread.ts";
import { organizeTools } from "../threads/tools/organize-thread.ts";
import { trashTools } from "../workspaces/tools/move-to-trash.ts";
import type { Outside, RunContext, ToolSpec, Write } from "./tool.ts";
import { effectiveRule } from "./tools.rules.ts";
import type { Grant, Place, SavedRule } from "./tools.rules.ts";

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
    ...salesReportTools,
    ...labelTools,
    ...agentTools,
    ...writingTools,
    ...peopleTools,
    ...organizeTools,
    ...threadTools,
    ...flagTools,
    ...routineTools,
    ...skillTools,
    ...learningTools,
    ...onComputer,
  },
});

registerFamily({
  rule: "ask",
  tools: {
    ...closingTools,
    ...trashTools,
    ...salesSettingsTools,
    ...salesMergeTools,
    ...salesImportTools,
  },
});

/** The tools of an agent whose rule people can change, with the rule that holds until they do. */
export const changeableTools = (hasComputers: boolean) =>
  [...tools].flatMap(([key, { spec, rule }]) =>
    spec.setting && (hasComputers || !(key in onComputer))
      ? [{ key, rule, isRead: spec.effect === "read", ...spec.setting }]
      : [],
  );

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
    if (spec.offered(context) && ruleOf(saved, name, place) !== "off") {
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
  return spec && spec.effect !== "read" && spec.offered(context) ? spec.prepare(input) : null;
}
