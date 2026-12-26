import { tool } from "ai";
import type { Tool } from "ai";
import type { z } from "zod";
import type { Reader } from "../../repositories/database.ts";
import type { Job } from "../../repositories/queue.ts";
import type { WorkspaceRecords } from "../../repositories/workspace-records.ts";
import type { Runtime } from "../runtime.ts";

export interface RunContext {
  runtime: Runtime;
  reader: Reader;
  job: Job;
  agentId: string | null;
}

export interface Call extends RunContext {
  agentId: string;
  records: WorkspaceRecords;
  run: NonNullable<Awaited<ReturnType<WorkspaceRecords["runs"]["hold"]>>>;
  step: number;
  toolCallId: string;
}

type Offered = (context: RunContext) => boolean;
type Output = z.core.util.JSONType;
interface Write {
  exclusive: boolean;
  run: (call: Call) => Promise<Output>;
}

export type ToolSpec = { offered: Offered } & (
  | { effect: "read"; tool: (context: RunContext) => Tool }
  | { effect: "write"; tool: Tool; prepare: (input: unknown) => Write }
);

interface Definition<Input> {
  description: string;
  input: z.ZodType<Input>;
  offered: Offered;
}

export const unavailable = "This tool is unavailable. Nothing changed.";

/** The SDK validates the input and runs reads during the step. It can repeat them. */
export function reads<Input>({
  description,
  input,
  offered,
  run,
}: Definition<Input> & {
  run: (context: RunContext, input: Input) => Promise<object | string>;
}): ToolSpec {
  return {
    effect: "read",
    offered,
    tool: (context) =>
      tool({
        description,
        inputSchema: input,
        execute: async (given) => (offered(context) ? run(context, given) : unavailable),
      }),
  };
}

/** A saved call chooses its lock before entering the transaction that also saves the receipt. */
export function writes<Input>({
  description,
  input,
  offered,
  exclusive,
  run,
}: Definition<Input> & {
  exclusive?: (input: Input) => boolean;
  run: (call: Call, input: Input) => Promise<Output>;
}): ToolSpec {
  return {
    effect: "write",
    offered,
    tool: tool({ description, inputSchema: input }),
    prepare: (given) => {
      const parsed = input.safeParse(given);
      if (!parsed.success) {
        return { exclusive: false, run: async () => "The input was invalid. Nothing changed." };
      }
      return {
        exclusive: exclusive?.(parsed.data) ?? false,
        run: (call) => run(call, parsed.data),
      };
    },
  };
}
