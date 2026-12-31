import { setTimeout as sleep } from "node:timers/promises";
import type { ThreadModel } from "@company/shared";
import { tool } from "ai";
import type { ModelMessage, Tool } from "ai";
import type { Runtime } from "../../app/runtime.ts";
import { enter } from "../../database/gate.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { logFailure } from "../../platform/failure-log.ts";
import { isProblem } from "../../platform/problem.ts";
import type { DraftJob, Listener } from "../../platform/queue.ts";
import { ASIDE, deviceTurns } from "../devices/turns.service.ts";
import { findPlace } from "../models/models.service.ts";
import { openCalls } from "../runs/history.rules.ts";
import { requestModel, TICK_MS } from "../runs/instructions.text.ts";
import { LONGEST_WAIT_MS } from "../runs/limits.rules.ts";
import {
  DRAFT_INSTRUCTIONS,
  DRAFT_TOOL,
  draftInput,
  draftPrompt,
  readDraft,
} from "./drafts.text.ts";
import type { Failure } from "./drafts.text.ts";

const CONCURRENCY = 5;

/** What comes back is checked again, because the SDK passes on a call that does not fit. */
const saves: Tool = tool({
  description: "Saves the draft of the skill.",
  inputSchema: draftInput,
});
const tools = { [DRAFT_TOOL]: saves };

/**
 * Asks the model of the thread for a draft until it gives one, the tries are over or the recording is
 * gone. A worker that takes the job over asks again, and only one of them can save. On a device it is a
 * session of its own, beside whatever the thread does there.
 */
async function writeDraft(runtime: Runtime, job: DraftJob, signal: AbortSignal) {
  const { workspaceId, userId, recordingId, attempt } = job;
  const inWorkspace = <T>(work: (records: WorkspaceRecords) => Promise<T>) =>
    enter(runtime.database, { workspaceId, userId, lock: "shared" }, ({ records }) =>
      work(records),
    );
  const isWanted = () =>
    inWorkspace(({ recordings }) => recordings.isDrafting(recordingId, attempt));
  const begun = await inWorkspace(({ recordings }) => recordings.find(recordingId));
  if (!begun) {
    return;
  }
  const turns = deviceTurns({
    runtime,
    workspaceId,
    reader: { userId },
    claim: { conversationId: begun.conversationId, recordingId },
    isHeld: ({ recordings }) => recordings.isDrafting(recordingId, attempt),
  });
  const save = async (records: WorkspaceRecords, saved: Promise<{ count: number }>) => {
    if ((await saved).count === 1) {
      await turns.end(records);
    }
  };
  const fail = (problem: Failure) =>
    inWorkspace((records) =>
      save(records, records.recordings.saveProblem(recordingId, attempt, problem)),
    );

  let tries = 0;
  /** What a device said before its call, in the turn under way. */
  let said: Array<ModelMessage> = [];
  while (!signal.aborted) {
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
    const ask = "model" in found.ask ? found.ask : turns.ask(found.ask, () => ASIDE);
    const lost = new AbortController();
    const outcome = await requestModel<ThreadModel>({
      ask,
      instructions: DRAFT_INSTRUCTIONS,
      messages: [{ role: "user", content: draftPrompt(row) }, ...said],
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
    const isRefused = await inWorkspace(async (records) => {
      const { recordings, models } = records;
      if (written) {
        // An answered draft asks nothing any more, whatever the model says.
        await save(records, recordings.saveDraft(recordingId, attempt, written));
      }
      // It cost something, also when the recording is gone by now. A plan pays for itself.
      if (spent && "connectionId" in spent && "provider" in ask) {
        const spender = {
          personId: userId,
          agentId: thread.agent.id,
          provider: ask.provider,
        };
        await models.addUsage(spender, spent);
      }
      // Another try could cost its person money, so only they begin one.
      const refusal =
        !written && outcome.kind !== "cancelled" && turns.isRefused()
          ? await turns.readRefusal(records)
          : null;
      if (refusal) {
        await save(records, recordings.saveProblem(recordingId, attempt, refusal));
      }
      return refusal !== null;
    });
    if (written || isRefused || outcome.kind === "cancelled") {
      return;
    }
    if (outcome.kind === "done" && turns.openOn() && openCalls(outcome.messages).length === 0) {
      said.push(...outcome.messages);
      continue;
    }
    said = [];
    if (outcome.kind === "too_long" || outcome.kind === "failed") {
      await fail(outcome.kind === "failed" ? "model_failed" : "too_long");
      return;
    }
    const wait = Math.max(
      runtime.limits.retries[tries] ?? Infinity,
      outcome.kind === "retry" ? outcome.after : 0,
    );
    if (wait > LONGEST_WAIT_MS) {
      const isAway = await inWorkspace(
        async ({ devices }) =>
          "deviceId" in ask.picked && (await devices.lockReady(ask.picked.deviceId)) === false,
      );
      await fail(isAway ? "device_away" : "model_failed");
      return;
    }
    tries += 1;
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
        // oxlint-disable-next-line preserve-caught-error
        throw new Error("Failed");
      }
    }
  });
