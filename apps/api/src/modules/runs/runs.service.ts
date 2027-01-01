import type { Runtime } from "../../app/runtime.ts";
import { logFailure } from "../../platform/failure-log.ts";
import { isProblem } from "../../platform/problem.ts";
import type { Delivery } from "../../platform/queue.ts";
import { sendTo } from "../computers/computer.client.ts";
import { deviceTurns } from "../devices/turns.service.ts";
import { asReader } from "./outcome.service.ts";
import type { Work } from "./outcome.service.ts";
import { nextRequest } from "./step.service.ts";

/** Returns false when another worker has to try again. */
export async function workOnRun(runtime: Runtime, job: Delivery, signal: AbortSignal) {
  try {
    const reader = await runtime.database.threadReader(job.workspaceId, job.conversationId);
    const claim =
      reader &&
      (await asReader({ runtime, job, reader }, ({ claims }) =>
        claims.take(job.runId, job.jobId, job.attempt),
      ));
    if (claim) {
      const work: Work = {
        runtime,
        job,
        reader,
        claim,
        signal,
        now: new Date().toISOString(),
        tries: 0,
        isTooLong: false,
        withoutPicture: false,
        mouse: { computer: null },
        turns: deviceTurns({
          database: runtime.database,
          workspaceId: job.workspaceId,
          reader,
          claim,
          isHeld: ({ claims }) => claims.keep(claim),
        }),
      };
      await work.turns.pickUp();
      let isOpen = true;
      while (isOpen && !signal.aborted) {
        isOpen = await nextRequest(work);
      }
      // Whoever goes on after an error or a shutdown reads what the turn had said.
      if (!signal.aborted) {
        await work.turns.end();
      }
      // A missed release expires after a minute. Commands may still be running.
      if (work.mouse.computer && !signal.aborted) {
        await sendTo(runtime, work.mouse.computer, "DELETE", "/runs/" + job.runId + "/mouse", {
          signal: AbortSignal.timeout(2000),
        })
          .then((response) => response.body?.cancel())
          .catch(() => null);
      }
    }
    return true;
  } catch (error) {
    if (isProblem(error) && error.code === "not_found") {
      return true;
    }
    logFailure("Working on a run failed", error);
    return false;
  }
}
