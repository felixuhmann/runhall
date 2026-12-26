import type { ToolSet } from "ai";
import { CLEARED, isLeftOut } from "../../domain/remember.ts";
import { agentTools } from "./agents.ts";
import { pageTools } from "./pages.ts";
import type { RunContext, ToolSpec } from "./tool.ts";
import { writingTools } from "./writing.ts";

const tools = new Map<string, ToolSpec>(
  Object.entries({
    ...pageTools,
    ...agentTools,
    ...writingTools,
  }),
);

export function toolsFor(context: RunContext): ToolSet {
  const offered: ToolSet = {};
  for (const [name, spec] of tools) {
    if (spec.offered(context)) {
      offered[name] = spec.effect === "read" ? spec.tool(context) : spec.tool;
    }
  }
  return offered;
}

export function prepareWrite(context: RunContext, name: string, input: unknown) {
  if (isLeftOut(name, input)) {
    return { exclusive: false, run: async () => CLEARED };
  }
  const spec = tools.get(name);
  return spec?.effect === "write" && spec.offered(context) ? spec.prepare(input) : null;
}
