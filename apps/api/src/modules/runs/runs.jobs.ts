import type { Runtime } from "../../app/runtime.ts";
import { logFailure } from "../../platform/failure-log.ts";
import { isProblem } from "../../platform/problem.ts";
import type { Listener } from "../../platform/queue.ts";
import { checkHandBack } from "../computers/desktop.service.ts";
import { LOOK_BACKS_AT_ONCE } from "../learning/look-back.rules.ts";
import { lookBack } from "../learning/look-back.service.ts";
import { deliver } from "./deliver.service.ts";
import { workOnRun } from "./runs.service.ts";

/** How many runs one worker process takes on. They mostly wait for models. */
const CONCURRENCY = 20;

/** What a thread needs beside its runs. Nothing is left to do once the thread is gone. */
async function unlessGone(work: Promise<void>, failure: string) {
  try {
    await work;
  } catch (error) {
    if (!isProblem(error) || error.code !== "not_found") {
      logFailure(failure, error);
      // pg-boss stores what it catches with every cause, and those can quote a thread.
      // oxlint-disable-next-line preserve-caught-error
      throw new Error("Failed");
    }
  }
}

export async function workOnRuns(runtime: Runtime, listener: Listener) {
  await runtime.database.queue.ready();
  await listener.runs(CONCURRENCY, async (job, signal) => {
    if (!(await workOnRun(runtime, job, signal))) {
      // pg-boss stores what it catches with every cause, and those can quote a page.
      throw new Error("Failed");
    }
  });
  await listener.threads((job) =>
    unlessGone(
      job.kind === "hand_back" ? checkHandBack(runtime, job) : deliver(runtime, job),
      "Delivering a thread update failed",
    ),
  );
  await listener.lookBacks(LOOK_BACKS_AT_ONCE, (job, signal) =>
    unlessGone(lookBack(runtime, job, signal), "Looking back failed"),
  );
}
