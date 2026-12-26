import type { ToolSet } from "ai";
import type { z } from "zod";
import type { Reader } from "../../repositories/database.ts";
import type { Job } from "../../repositories/queue.ts";
import type { WorkspaceRecords } from "../../repositories/workspace-records.ts";
import { askTools } from "../ask-tools.ts";
import type { Runtime } from "../runtime.ts";
import { delegate, handOver, listAgents, manageTask, tasks } from "./agents.ts";

export interface Context {
  runtime: Runtime;
  reader: Reader;
  job: Job;
}

export interface Write extends Context {
  records: WorkspaceRecords;
  run: NonNullable<Awaited<ReturnType<WorkspaceRecords["runs"]["hold"]>>>;
  step: number;
}

/** Reading tools execute inside the model step. A write has no SDK execute, only a saved call. */
function write<Input>(
  definition: { description: string; inputSchema: z.ZodType<Input> },
  execute: (context: Write, input: Input) => Promise<z.core.util.JSONType>,
) {
  return {
    tool: definition,
    run: (context: Write, input: unknown) => {
      const parsed = definition.inputSchema.safeParse(input);
      return parsed.success
        ? execute(context, parsed.data)
        : "The input was invalid. Nothing changed.";
    },
  };
}

const writes = new Map<string, ReturnType<typeof write>>([
  ["delegate", write(delegate, handOver)],
  ["tasks", write(tasks, manageTask)],
]);

export function toolsFor(context: Context, agent: boolean): ToolSet {
  const { runtime, reader, job } = context;
  const tools: ToolSet = askTools(runtime, reader, job);
  if (agent) {
    tools.list_agents = listAgents(context);
    for (const [name, spec] of writes) {
      tools[name] = spec.tool;
    }
  }
  return tools;
}

export const runWrite = (context: Write, name: string, input: unknown) =>
  writes.get(name)?.run(context, input) ?? "This tool is unavailable. Nothing changed.";
