import type { Runtime } from "../../app/runtime.ts";
import { logFailure } from "../../platform/failure-log.ts";
import { isProblem } from "../../platform/problem.ts";
import type { Listener } from "../../platform/queue.ts";
import { writeDraft } from "./drafts.service.ts";

const CONCURRENCY = 5;

export const workOnDrafts = (runtime: Runtime, listener: Listener) =>
  listener.drafts(CONCURRENCY, async (job, signal) => {
    try {
      await writeDraft(runtime, job, signal);
      // A worker that has to stop gives the job to another one, which goes on with this attempt.
      if (!signal.aborted) {
        await runtime.database.endDraftAttempt(job);
      }
    } catch (error) {
      // Its person has left, and the recording went with them.
      if (!isProblem(error) || error.code !== "not_found") {
        logFailure("Writing a draft failed", error);
        // pg-boss stores what it catches with every cause, and those can quote a recording.
        // oxlint-disable-next-line preserve-caught-error
        throw new Error("Failed");
      }
    }
  });
