import { setTimeout as sleep } from "node:timers/promises";
import type { DraftProblem } from "@company/shared";
import { tool } from "ai";
import type { Tool } from "ai";
import {
  DRAFT_INSTRUCTIONS,
  DRAFT_TOOL,
  draftInput,
  draftPrompt,
  readDraft,
} from "../domain/draft.ts";
import { LONGEST_WAIT_MS } from "../domain/limits.ts";
import type { DraftJob, Listener } from "../repositories/queue.ts";
import type { WorkspaceRecords } from "../repositories/workspace-records.ts";
import { logFailure } from "./failure-log.ts";
import { enter } from "./gate.ts";
import { requestModel, TICK_MS } from "./model-request.ts";
import { findPlace } from "./models.ts";
import { isProblem } from "./problem.ts";
import type { Runtime } from "./runtime.ts";

const CONCURRENCY = 5;

/** What comes back is checked again, because the SDK passes on a call that does not fit. */
const saves: Tool = tool({
  description: "Saves the draft of the skill.",
  inputSchema: draftInput,
});
const tools = { [DRAFT_TOOL]: saves };

/**
 * Asks the model of the thread for a draft until it gives one, the tries are over or the recording is
 * gone. A worker that takes the job over asks again, and only one of them can save.
 */
async function writeDraft(runtime: Runtime, job: DraftJob, signal: AbortSignal) {
  const { workspaceId, userId, recordingId, attempt } = job;
  const inWorkspace = <T>(work: (records: WorkspaceRecords) => Promise<T>) =>
    enter(runtime.database, { workspaceId, userId, lock: "shared" }, ({ records }) =>
      work(records),
    );
  const isWanted = () =>
    inWorkspace(({ recordings }) => recordings.isDrafting(recordingId, attempt));
  const fail = (problem: DraftProblem) =>
    inWorkspace(({ recordings }) => recordings.saveProblem(recordingId, attempt, problem));

  for (let tries = 0; !signal.aborted; tries += 1) {
    const work = await inWorkspace(async ({ recordings, runs }) => {
      const row = await recordings.find(recordingId);
      const thread = row && (await runs.thread(row.conversationId));
      return thread && row.drafting === attempt ? { row, thread } : null;
    });
    if (!work) {
      return;
    }
    const { row, thread } = work;
    const found = await findPlace(runtime, { userId }, workspaceId, thread.model, {
      personId: userId,
      privateTo: thread.privateTo,
      isKept: true,
    });
    if ("refusal" in found) {
      await fail(found.refusal);
      return;
    }
    const { ask } = found;
    if (!("model" in ask)) {
      await fail("on_device");
      return;
    }
    const lost = new AbortController();
    const outcome = await requestModel({
      ask,
      instructions: DRAFT_INSTRUCTIONS,
      messages: [{ role: "user", content: draftPrompt(row) }],
      tools,
      signal: AbortSignal.any([signal, lost.signal]),
      onProgress: async () => {
        if (!(await isWanted())) {
          lost.abort();
        }
      },
    });
    const written = outcome.kind === "done" ? readDraft(outcome.messages) : null;
    const spent = "spent" in outcome ? outcome.spent : undefined;
    await inWorkspace(async ({ recordings, models }) => {
      if (written) {
        // An answered draft asks nothing any more, whatever the model says.
        await recordings.saveDraft(recordingId, attempt, written);
      }
      // It cost something, also when the recording is gone by now.
      if (spent) {
        const spender = {
          personId: userId,
          agentId: thread.agent.id,
          provider: ask.provider,
        };
        await models.addUsage(spender, spent);
      }
    });
    if (written || outcome.kind === "cancelled") {
      return;
    }
    if (outcome.kind === "too_long" || outcome.kind === "failed") {
      await fail(outcome.kind === "failed" ? "model_failed" : "too_long");
      return;
    }
    const wait = Math.max(
      runtime.limits.retries[tries] ?? Infinity,
      outcome.kind === "retry" ? outcome.after : 0,
    );
    if (wait > LONGEST_WAIT_MS) {
      await fail("model_failed");
      return;
    }
    const until = Date.now() + wait;
    while (!signal.aborted && Date.now() < until && (await isWanted())) {
      await sleep(Math.min(TICK_MS, Math.max(until - Date.now(), 0)), undefined, { signal }).catch(
        () => undefined,
      );
    }
  }
}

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
        throw new Error("Failed", { cause: error });
      }
    }
  });
