import type { Claim } from "../repositories/run-records.ts";
import type { WorkspaceRecords } from "../repositories/workspace-records.ts";
import { enterAs } from "./gate.ts";
import { runWrite } from "./tools/registry.ts";
import type { Context } from "./tools/registry.ts";

/** Each effect commits with its result under the claim. After a crash only missing calls remain. */
export async function settleCalls(
  context: Context & { claim: Claim; signal: AbortSignal },
  calls: Awaited<ReturnType<WorkspaceRecords["runs"]["pending"]>>,
) {
  const { runtime, job, reader, claim, signal } = context;
  for (const call of calls) {
    if (signal.aborted) {
      return false;
    }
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
        const { step, toolCallId, toolName, input } = call;
        const output = await runWrite({ ...context, records, run, step }, toolName, input);
        await runs.append(claim, {
          kind: "result",
          content: { step, toolCallId, tool: toolName, output },
        });
        if (
          call === calls.at(-1) &&
          (await tasks.from(job.conversationId, true)).some((task) => task.endedAt)
        ) {
          await tasks.notify(job.conversationId);
        }
        return true;
      },
      true,
    );
    if (!saved) {
      return false;
    }
  }
  return true;
}
