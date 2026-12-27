import type { Claim } from "../repositories/run-records.ts";
import type { WorkspaceRecords } from "../repositories/workspace-records.ts";
import { enterAs } from "./gate.ts";
import { prepareWrite } from "./tools/registry.ts";
import { unavailable } from "./tools/tool.ts";
import type { RunContext } from "./tools/tool.ts";

/** Each effect commits with its result under the claim. After a crash only missing calls remain. */
export async function settleCalls(
  context: RunContext & { agentId: string; claim: Claim; signal: AbortSignal },
  calls: Awaited<ReturnType<WorkspaceRecords["runs"]["pending"]>>,
) {
  const { runtime, job, reader, claim, signal } = context;
  for (const call of calls) {
    if (signal.aborted) {
      return false;
    }
    const { step, toolCallId, toolName, input } = call;
    const write = prepareWrite(context, toolName, input);
    const saved = await enterAs(
      runtime.database,
      job.workspaceId,
      reader,
      async ({ records }) => {
        const { runs, tasks } = records;
        const run = await runs.hold(job.conversationId);
        if (!run || run.id !== job.runId || run.claim !== claim.claim || run.status !== "running") {
          return false;
        }
        const output = write
          ? await write.run({ ...context, records, run, step, toolCallId })
          : unavailable;
        await runs.append(claim, {
          kind: "result",
          content: { step, toolCallId, tool: toolName, output },
        });
        if (
          call === calls.at(-1) &&
          (await tasks.open(job.conversationId)).some((task) => task.endedAt)
        ) {
          await tasks.notify(job.conversationId);
        }
        return true;
      },
      write?.exclusive ? true : "shared",
    );
    if (!saved) {
      return false;
    }
  }
  return true;
}
