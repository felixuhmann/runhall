import { setTimeout as sleep } from "node:timers/promises";
import { findOlder, SUMMARY_INSTRUCTIONS, summaryPrompt } from "../domain/compaction.ts";
import { CONTEXT_SHARE, LONGEST_WAIT_MS } from "../domain/limits.ts";
import {
  contextSize,
  hasNewSummary,
  LAST_STEP,
  reasonToPause,
  stepsSinceContinue,
  toMessages,
  withoutOldReasoning,
} from "../domain/run.ts";
import type { Draft, Reason } from "../domain/run.ts";
import type { Delivery, Job } from "../repositories/queue.ts";
import type { Claim } from "../repositories/run-records.ts";
import type { WorkspaceRecords } from "../repositories/workspace-records.ts";
import { askTools } from "./ask-tools.ts";
import { logFailure } from "./failure-log.ts";
import { enter } from "./gate.ts";
import { agentInstructions, ASK_INSTRUCTIONS, requestModel, TICK_MS } from "./model-request.ts";
import { findModel, isSame } from "./models.ts";
import { isProblem } from "./problem.ts";
import type { Runtime } from "./runtime.ts";

/** How many runs one worker process takes on. They mostly wait for models. */
const CONCURRENCY = 20;

/** Every transaction enters as the person who asked, so nothing works once they left. */
const asAsker =
  ({ database }: Runtime, { userId, workspaceId }: Job) =>
  <T>(work: (runs: WorkspaceRecords["runs"]) => Promise<T>) =>
    enter(database, { userId, workspaceId }, ({ records }) => work(records.runs));

interface Work {
  runtime: Runtime;
  job: Job;
  claim: Claim;
  signal: AbortSignal;
  /** How often the next step has failed. */
  tries: number;
  /** Whether the endpoint refused the next step because of its length. */
  isTooLong: boolean;
}

async function pause({ runtime, job, claim }: Work, reason: Reason, isCutOff = false) {
  await asAsker(runtime, job)((runs) => runs.pause(claim, reason, isCutOff));
  return false;
}

/** Waits longer after each try. Returns false when there is nothing to come back to. */
async function waitToRetry(work: Work, draft: Draft, after: number): Promise<boolean> {
  const { runtime, job, claim, signal } = work;
  const run = asAsker(runtime, job);
  const wait = Math.max(runtime.limits.retries[work.tries] ?? Infinity, after);
  if (wait > LONGEST_WAIT_MS) {
    return pause(work, "model_failed", true);
  }
  work.tries += 1;
  const until = Date.now() + wait;
  let isHeld = await run((runs) => runs.saveDraft(claim, { ...draft, doing: "retrying" }, true));
  while (isHeld && !signal.aborted && Date.now() < until) {
    await sleep(Math.min(TICK_MS, until - Date.now()), undefined, { signal }).catch(
      () => undefined,
    );
    isHeld = await run((runs) => runs.holds(claim));
  }
  return isHeld;
}

/** Makes one model request, for a step or for a summary. Returns whether there is more to do. */
async function nextRequest(work: Work): Promise<boolean> {
  const { runtime, job, claim, signal } = work;
  const { userId, workspaceId, runId } = job;
  const run = asAsker(runtime, job);

  const { thread, agent } = await run(async (runs) => ({
    thread: await runs.thread(claim.conversationId),
    agent: await runs.agentOf(runId),
  }));
  const found = await findModel(runtime, userId, workspaceId, thread?.model ?? null);
  if ("refusal" in found) {
    return pause(work, found.refusal);
  }
  const { ask } = found;
  // The last look before the request, so that nothing more goes out after Stop, without access or
  // to a model that was removed.
  const last = await run(async (runs) =>
    (await runs.holds(claim))
      ? {
          picked: (await runs.thread(claim.conversationId))?.model,
          saved: await runs.events(claim.conversationId),
        }
      : null,
  );
  if (!last) {
    return false;
  }
  const { saved } = last;
  if (!last.picked || !isSame(last.picked, ask.picked)) {
    return true;
  }
  const own = saved.filter((row) => row.runId === runId);
  const reason = reasonToPause(own, claim.claim, runtime.limits.steps);
  if (reason) {
    return pause(work, reason);
  }

  const kept = withoutOldReasoning(saved, { runId, model: ask.picked });
  const messages = toMessages(kept);
  const { contextWindow } = ask;
  const older = hasNewSummary(saved) ? null : findOlder(messages);
  const isFull =
    contextWindow !== null && contextSize(saved, kept, messages) >= contextWindow * CONTEXT_SHARE;
  const toSummarize = work.isTooLong || isFull ? older : null;
  const isLast = stepsSinceContinue(own) === runtime.limits.steps - 1;

  const instructions = agent ? agentInstructions(agent) : ASK_INSTRUCTIONS;
  const lost = new AbortController();
  let draft: Draft = { text: "", lookups: [], doing: null };
  const outcome = await requestModel({
    ask,
    signal: AbortSignal.any([signal, lost.signal]),
    onProgress: async (reply) => {
      const isEmpty = !reply.text && reply.lookups.length === 0;
      draft = toSummarize
        ? { text: "", lookups: [], doing: "summarizing" }
        : { ...reply, doing: work.tries > 0 && isEmpty ? "retrying" : null };
      if (!(await run((runs) => runs.saveDraft(claim, draft)))) {
        lost.abort();
      }
    },
    ...(toSummarize
      ? {
          instructions: SUMMARY_INSTRUCTIONS,
          messages: [{ role: "user", content: summaryPrompt(toSummarize.older, contextWindow) }],
        }
      : {
          instructions: instructions.text,
          ...(isLast
            ? { messages: [...messages, { role: "user", content: LAST_STEP }] }
            : { messages, tools: askTools(runtime, job, claim.conversationId) }),
        }),
  });

  if ((outcome.kind === "failed" || outcome.kind === "retry") && outcome.spent) {
    const { spent } = outcome;
    await run((runs) => runs.addUsage(spent));
  }
  switch (outcome.kind) {
    case "cancelled":
      return false;
    case "failed":
      return pause(work, "model_failed", outcome.isCutOff);
    case "retry":
      return waitToRetry(work, draft, outcome.after);
    case "too_long":
      if (toSummarize || !older) {
        return pause(work, "too_long");
      }
      work.isTooLong = true;
      return true;
    case "done":
  }
  work.tries = 0;
  const { text, spent, isAnswer } = outcome;
  if (toSummarize) {
    const { upTo } = toSummarize;
    return run((runs) => runs.saveSummary(claim, { ...spent, text, upTo, claim: claim.claim }));
  }
  work.isTooLong = false;
  const step = {
    ...spent,
    messages: outcome.messages,
    instructions: instructions.version,
    seen: saved.at(-1)?.position ?? 0,
    claim: claim.claim,
  };
  return run((runs) => runs.saveStep(claim, step, isAnswer && !isLast));
}

/** Returns false when another worker has to try again. */
async function workOnRun(runtime: Runtime, job: Delivery, signal: AbortSignal) {
  try {
    const claim = await asAsker(runtime, job)((runs) => runs.take(job.runId, job.attempt));
    if (claim) {
      const work: Work = { runtime, job, claim, signal, tries: 0, isTooLong: false };
      let isOpen = true;
      while (isOpen && !signal.aborted) {
        isOpen = await nextRequest(work);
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

export const workOnRuns = (runtime: Runtime) =>
  runtime.database.queue.work(CONCURRENCY, async (job, signal) => {
    if (!(await workOnRun(runtime, job, signal))) {
      // pg-boss stores what it catches with every cause, and those can quote a page.
      throw new Error("Failed");
    }
  });
