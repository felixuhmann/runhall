import { setTimeout as sleep } from "node:timers/promises";
import type { DraftProblem, ThreadModel } from "@company/shared";
import { tool } from "ai";
import type { ModelMessage, Tool } from "ai";
import type { Runtime } from "../../app/runtime.ts";
import { enter } from "../../database/gate.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import type { DraftJob } from "../../platform/queue.ts";
import { ASIDE } from "../devices/turns.rules.ts";
import { deviceTurns } from "../devices/turns.service.ts";
import { findPlace } from "../models/open-model.service.ts";
import { requestModel, TICK_MS } from "../models/request.client.ts";
import type { ModelInUse } from "../models/request.client.ts";
import { openCalls } from "../runs/history.rules.ts";
import { LONGEST_WAIT_MS } from "../runs/limits.rules.ts";
import { draftInput } from "./drafts.schemas.ts";
import { DRAFT_INSTRUCTIONS, DRAFT_TOOL, draftPrompt, readDraft } from "./drafts.text.ts";

/** What comes back is checked again, because the SDK passes on a call that does not fit. */
const saves: Tool = tool({
  description: "Saves the draft of the skill.",
  inputSchema: draftInput,
});
const tools = { [DRAFT_TOOL]: saves };

interface Writing {
  runtime: Runtime;
  job: DraftJob;
  signal: AbortSignal;
  inWorkspace: <T>(work: (records: WorkspaceRecords) => Promise<T>) => Promise<T>;
  turns: ReturnType<typeof deviceTurns>;
}

/**
 * Asks the model of the thread for a draft until it gives one, the tries are over or the recording is
 * gone. A worker that takes the job over asks again, and only one of them can save. On a device it is a
 * session of its own, beside whatever the thread does there.
 */
export async function writeDraft(runtime: Runtime, job: DraftJob, signal: AbortSignal) {
  const { workspaceId, userId, recordingId, attempt } = job;
  const inWorkspace: Writing["inWorkspace"] = (work) =>
    enter(runtime.database, { workspaceId, userId, lock: "shared" }, ({ records }) =>
      work(records),
    );
  const begun = await inWorkspace(({ recordings }) => recordings.find(recordingId));
  if (!begun) {
    return;
  }
  const turns = deviceTurns({
    database: runtime.database,
    workspaceId,
    reader: { userId },
    claim: { conversationId: begun.conversationId, recordingId },
    isHeld: ({ recordings }) => recordings.isDrafting(recordingId, attempt),
  });
  const writing = { runtime, job, signal, inWorkspace, turns };

  let tries = 0;
  /** What a device said before its call, in the turn under way. */
  let said: Array<ModelMessage> = [];
  while (!signal.aborted) {
    const work = await findWork(writing);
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
      await fail(writing, found.refusal);
      return;
    }
    const model = "model" in found.ask ? found.ask : turns.ask(found.ask, () => ASIDE);
    const outcome = await askForDraft(writing, model, [
      { role: "user", content: draftPrompt(row) },
      ...said,
    ]);
    if (await saveOutcome(writing, thread.agent.id, model, outcome)) {
      return;
    }
    if (outcome.kind === "done" && turns.openOn() && openCalls(outcome.messages).length === 0) {
      said.push(...outcome.messages);
      continue;
    }
    said = [];
    if (outcome.kind === "too_long" || outcome.kind === "failed") {
      await fail(writing, outcome.kind === "failed" ? "model_failed" : "too_long");
      return;
    }
    const wait = Math.max(
      runtime.limits.retries[tries] ?? Infinity,
      outcome.kind === "retry" ? outcome.after : 0,
    );
    if (wait > LONGEST_WAIT_MS) {
      await fail(writing, (await isAway(writing, model)) ? "device_away" : "model_failed");
      return;
    }
    tries += 1;
    await waitWhileWanted(writing, wait);
  }
}

type Outcome = Awaited<ReturnType<typeof requestModel<ThreadModel>>>;
type Model = ModelInUse | ReturnType<Writing["turns"]["ask"]>;

const isWanted = ({ inWorkspace, job: { recordingId, attempt } }: Writing) =>
  inWorkspace(({ recordings }) => recordings.isDrafting(recordingId, attempt));

/** Null once this attempt is over or the thread is gone. */
const findWork = ({ inWorkspace, job: { recordingId, attempt } }: Writing) =>
  inWorkspace(async ({ recordings, threads }) => {
    const row = await recordings.find(recordingId);
    const thread = row && (await threads.thread(row.conversationId));
    return thread && row.drafting === attempt ? { row, thread } : null;
  });

function askForDraft(writing: Writing, model: Model, messages: Array<ModelMessage>) {
  const lost = new AbortController();
  return requestModel<ThreadModel>({
    ask: model,
    instructions: DRAFT_INSTRUCTIONS,
    messages,
    tools,
    signal: AbortSignal.any([writing.signal, lost.signal]),
    onProgress: async () => {
      if (!(await isWanted(writing))) {
        lost.abort();
      }
    },
  });
}

/** Ends the turn on a device too, if this attempt was still the one that counts. */
async function save(
  { turns }: Writing,
  records: WorkspaceRecords,
  saved: Promise<{ count: number }>,
) {
  if ((await saved).count === 1) {
    await turns.end(records);
  }
}

const fail = (writing: Writing, problem: DraftProblem) =>
  writing.inWorkspace((records) => saveProblem(writing, records, problem));

const saveProblem = (writing: Writing, records: WorkspaceRecords, problem: DraftProblem) => {
  const { recordingId, attempt } = writing.job;
  return save(writing, records, records.recordings.saveProblem(recordingId, attempt, problem));
};

/** Saves a draft or a refusal, and what the request cost. Returns whether the attempt is over. */
async function saveOutcome(
  writing: Writing,
  agentId: string,
  model: Model,
  outcome: Outcome,
): Promise<boolean> {
  const { inWorkspace, turns, job } = writing;
  const { userId, recordingId, attempt } = job;
  const written = outcome.kind === "done" ? readDraft(outcome.messages) : null;
  const spent = "spent" in outcome ? outcome.spent : undefined;
  const isRefused = await inWorkspace(async (records) => {
    const { recordings, models } = records;
    if (written) {
      // An answered draft asks nothing any more, whatever the model says.
      await save(writing, records, recordings.saveDraft(recordingId, attempt, written));
    }
    // It cost something, also when the recording is gone by now. A plan pays for itself.
    if (spent && "connectionId" in spent && "provider" in model) {
      await models.addUsage({ personId: userId, agentId, provider: model.provider }, spent);
    }
    // Another try could cost its person money, so only they begin one.
    const refusal =
      !written && outcome.kind !== "cancelled" && turns.isRefused()
        ? await turns.readRefusal(records)
        : null;
    if (refusal) {
      await saveProblem(writing, records, refusal);
    }
    return refusal !== null;
  });
  return written !== null || isRefused || outcome.kind === "cancelled";
}

/** Whether the model is on a computer that does not answer. */
const isAway = ({ inWorkspace }: Writing, { picked }: Model) =>
  inWorkspace(
    async ({ devices }) =>
      "deviceId" in picked && (await devices.lockReady(picked.deviceId)) === false,
  );

async function waitWhileWanted(writing: Writing, wait: number) {
  const { signal } = writing;
  const until = Date.now() + wait;
  while (!signal.aborted && Date.now() < until && (await isWanted(writing))) {
    await sleep(Math.min(TICK_MS, Math.max(until - Date.now(), 0)), undefined, { signal }).catch(
      () => undefined,
    );
  }
}
