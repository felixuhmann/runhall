import { reasonToPause, toMessages } from "../domain/run.ts";
import type { Reason } from "../domain/run.ts";
import type { Job } from "../repositories/queue.ts";
import type { Claim } from "../repositories/run-records.ts";
import type { WorkspaceRecords } from "../repositories/workspace-records.ts";
import { logFailure } from "./failure-log.ts";
import { enter } from "./gate.ts";
import { takeStep } from "./model-step.ts";
import { findAskModel } from "./models.ts";
import { pageTools } from "./page-tools.ts";
import { isProblem } from "./problem.ts";
import type { Runtime } from "./runtime.ts";

/** How many runs one worker process takes on. They mostly wait for models. */
const CONCURRENCY = 20;

/** Every transaction enters as the person who asked, so nothing works once they left. */
const asAsker =
  ({ database }: Runtime, { userId, workspaceId }: Job) =>
  <T>(work: (runs: WorkspaceRecords["runs"]) => Promise<T>) =>
    enter(database, { userId, workspaceId }, ({ records }) => work(records.runs));

/** Does the next step of a run from what is saved. Returns whether there is another one to do. */
async function nextStep(
  runtime: Runtime,
  job: Job,
  claim: Claim,
  signal: AbortSignal,
): Promise<boolean> {
  const { userId, workspaceId, runId } = job;
  const run = asAsker(runtime, job);
  const pause = async (reason: Reason) => {
    await run((runs) => runs.pause(claim, reason));
    return false;
  };

  const saved = await run((runs) => runs.events(claim.conversationId));
  const own = saved.filter((row) => row.runId === runId);
  const reason = reasonToPause(
    own.map(({ event }) => event),
    claim.claim,
  );
  if (reason) {
    return pause(reason);
  }
  const ask = await findAskModel(runtime, userId, workspaceId);
  if (!ask) {
    return pause("no_model");
  }

  const lost = new AbortController();
  const outcome = await takeStep({
    ask,
    messages: toMessages(saved.map(({ event }) => event)),
    tools: pageTools(runtime, userId, workspaceId),
    silence: runtime.modelSilence,
    signal: AbortSignal.any([signal, lost.signal]),
    onProgress: async (draft) => {
      if (!(await run((runs) => runs.saveDraft(claim, draft)))) {
        lost.abort();
      }
    },
  });
  if (outcome.kind !== "done") {
    return outcome.kind === "failed" ? pause("model_failed") : false;
  }
  const { step, isAnswer } = outcome;
  const isSaved = await run((runs) =>
    runs.saveStep(claim, { ...step, claim: claim.claim }, isAnswer),
  );
  return isSaved && !isAnswer;
}

async function continueRun(runtime: Runtime, job: Job, signal: AbortSignal) {
  try {
    const claim = await asAsker(runtime, job)((runs) => runs.take(job.runId));
    let isOpen = claim !== null;
    while (claim && isOpen && !signal.aborted) {
      isOpen = await nextStep(runtime, job, claim, signal);
    }
  } catch (error) {
    if (error instanceof Error && isProblem(error) && error.code === "not_found") {
      return;
    }
    logFailure("Working on a run failed", error);
    // pg-boss stores what it catches, and the message can quote a page.
    throw new Error("Failed", { cause: error });
  }
}

/** Works on runs until the returned function is called, which hands them to other workers. */
export const workOnRuns = (runtime: Runtime) =>
  runtime.database.queue.work(CONCURRENCY, (job, signal) => continueRun(runtime, job, signal));
