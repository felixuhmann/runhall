import { recording as taken } from "@company/computer";
import type { Recording as Taken } from "@company/computer";
import { draftProblem, isPlanPause } from "@company/shared";
import type {
  AnswerDraftInput,
  Desktop,
  Recording,
  RecordingSummary,
  SaveDraftInput,
  Skill,
} from "@company/shared";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { enter } from "../../database/gate.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { Problem } from "../../platform/problem.ts";
import { storableText } from "../../platform/stored-json.ts";
import { isNobody, sendTo } from "../computers/computer.client.ts";
import type { Address } from "../computers/computers.schemas.ts";
import { desktopFor, screenFor } from "../computers/desktop.service.ts";
import { addWrittenSkill } from "../skills/change.service.ts";
import { isShown, linesOf } from "./recordings.rules.ts";

interface Target {
  workspaceId: string;
  conversationId: string;
  recordingId: string;
}
interface Saved {
  workspaceId: string;
  recordingId: string;
}

type Row = NonNullable<Awaited<ReturnType<WorkspaceRecords["recordings"]["find"]>>>;

function draftOf({ drafting, problem, draft, question, answer }: Row): Recording["draft"] {
  if (problem !== null) {
    return { state: "failed", problem: draftProblem.parse(problem) };
  }
  if (drafting !== null || draft === null) {
    return { state: "writing" };
  }
  return question !== null && answer === null
    ? { state: "asking", question }
    : { state: "ready", ...draft };
}

const toRecording = (row: Row): Recording => ({
  id: row.id,
  conversationId: row.conversationId,
  at: row.createdAt.toISOString(),
  actions: row.actions,
  draft: draftOf(row),
});

const ownerOf = (actor: Actor, { conversationId }: Target) =>
  new URLSearchParams({ person: actor.id, thread: conversationId }).toString();

/** Null when the computer did not answer. */
const send = (runtime: Runtime, screen: Address, method: string, path: string) =>
  sendTo(runtime, screen, method, path, { signal: AbortSignal.timeout(12_000) }).then(
    (answer) => (isNobody(answer) ? null : answer),
    () => null,
  );

/**
 * What someone does is only in the memory of the computer until they choose Done. So Cancel, a closed
 * laptop and a computer that goes away leave nothing behind.
 */
export async function startRecording(
  runtime: Runtime,
  actor: Actor,
  target: Target,
): Promise<Desktop> {
  const desktop = await desktopFor(runtime, actor, target, "take");
  const screen = await screenFor(runtime, actor, target);
  if (desktop.state !== "awake" || !desktop.driver?.isYou || !screen) {
    return desktop;
  }
  const path = `/recordings/${target.recordingId}?${ownerOf(actor, target)}`;
  const answer = await send(runtime, screen, "PUT", path);
  await answer?.body?.cancel();
  if (!answer?.ok) {
    throw new Problem(answer?.status === 409 ? "already_recording" : "computer_unavailable");
  }
  return desktopFor(runtime, actor, target, "look");
}

/** Deletes what the computer has of it and gives the computer back, as far as it still answers. */
async function drop(runtime: Runtime, actor: Actor, target: Target, screen: Address) {
  const path = `/recordings/${target.recordingId}?${ownerOf(actor, target)}`;
  const answer = await send(runtime, screen, "DELETE", path);
  await answer?.body?.cancel();
  // Otherwise the takeover and the recording end by themselves after a few minutes.
  await desktopFor(runtime, actor, target, "give").catch(() => undefined);
}

export async function cancelRecording(
  runtime: Runtime,
  actor: Actor,
  target: Target,
): Promise<Desktop> {
  const screen = await screenFor(runtime, actor, target);
  if (screen) {
    await drop(runtime, actor, target, screen);
  }
  return desktopFor(runtime, actor, target, "look");
}

async function stop(
  runtime: Runtime,
  actor: Actor,
  target: Target,
  screen: Address,
): Promise<Taken> {
  const path = `/recordings/${target.recordingId}/stop?${ownerOf(actor, target)}`;
  const answer = await send(runtime, screen, "POST", path);
  if (!answer?.ok) {
    await answer?.body?.cancel();
    throw new Problem(answer?.status === 404 ? "recording_gone" : "computer_unavailable");
  }
  return taken.parse(await answer.json());
}

/** Works again when repeated, also when the computer has forgotten the recording since. */
export async function finishRecording(
  runtime: Runtime,
  actor: Actor,
  target: Target,
): Promise<Recording> {
  const { workspaceId, conversationId, recordingId } = target;
  const screen = await screenFor(runtime, actor, target);
  const known = await find(runtime, actor, target);
  if (known) {
    return toRecording(known);
  }
  if (!screen) {
    throw new Problem("recording_gone");
  }
  const { actions, page } = await stop(runtime, actor, target, screen);
  if (!isShown(actions)) {
    await drop(runtime, actor, target, screen);
    throw new Problem("nothing_recorded");
  }
  await runtime.database.queue.ready();
  const saved = await enter(
    runtime.database,
    { userId: actor.id, workspaceId, lock: "shared" },
    async ({ records: { recordings } }) => {
      await recordings.add({
        id: recordingId,
        conversationId,
        userId: actor.id,
        actions: linesOf(actions),
        page: page && storableText(page),
      });
      return recordings.find(recordingId);
    },
  );
  if (!saved) {
    throw new Problem("already_created");
  }
  await drop(runtime, actor, target, screen);
  return toRecording(saved);
}

const find = ({ database }: Runtime, actor: Actor, { workspaceId, recordingId }: Saved) =>
  enter(database, { userId: actor.id, workspaceId }, ({ records }) =>
    records.recordings.find(recordingId),
  );

export async function readRecording(
  runtime: Runtime,
  actor: Actor,
  target: Saved,
): Promise<Recording> {
  const row = await find(runtime, actor, target);
  if (!row) {
    throw new Problem("not_found");
  }
  return toRecording(row);
}

/** Those of the caller, so that they find one again after they closed the window. */
export const listRecordings = (
  { database }: Runtime,
  actor: Actor,
  { workspaceId, conversationId }: Omit<Target, "recordingId">,
): Promise<Array<RecordingSummary>> =>
  enter(database, { userId: actor.id, workspaceId }, async ({ records }) =>
    (await records.recordings.of(conversationId)).map(({ createdAt, ...row }) => ({
      ...row,
      at: createdAt.toISOString(),
    })),
  );

/** Changes a draft and answers with what it is then, also when a repeated request changes nothing. */
async function change(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, recordingId }: Saved,
  work: (
    records: WorkspaceRecords,
    own: { id: string; userId: string; conversationId: string },
  ) => Promise<void>,
): Promise<Recording> {
  await database.queue.ready();
  return enter(database, { userId: actor.id, workspaceId, lock: "shared" }, async ({ records }) => {
    const read = async () => {
      const row = await records.recordings.find(recordingId);
      if (!row) {
        throw new Problem("not_found");
      }
      return row;
    };
    const { conversationId } = await read();
    await work(records, { id: recordingId, userId: actor.id, conversationId });
    return toRecording(await read());
  });
}

export const answerDraft = (
  runtime: Runtime,
  actor: Actor,
  target: Saved,
  { answer }: AnswerDraftInput,
) =>
  change(runtime, actor, target, ({ recordings }, own) =>
    recordings.answer(own, storableText(answer)),
  );

/** After the plan began to cost extra, this is the yes of the person for the whole thread and its tasks. */
export const retryDraft = (runtime: Runtime, actor: Actor, target: Saved) =>
  change(runtime, actor, target, async ({ recordings, turns }, own) => {
    // First, so that a repeated request sees that the first one has asked already.
    await turns.holdTree(own.conversationId);
    const row = await recordings.find(own.id);
    const problem = draftProblem.nullable().parse(row?.problem ?? null);
    if (isPlanPause(problem) && problem.because === "extra_usage") {
      await turns.mayCostExtra(own.conversationId);
    }
    await recordings.tryAgain(own);
  });

/** Adds the skill and deletes the recording, or does neither. */
export const saveDraft = (
  { database }: Runtime,
  actor: Actor,
  { workspaceId, recordingId }: Saved,
  { skillId, ...written }: SaveDraftInput,
): Promise<Skill> =>
  enter(database, { userId: actor.id, workspaceId, lock: "shared" }, async (entry) => {
    const { recordings, skills } = entry.records;
    // After a lost answer the recording is gone, and the skill of the first request is there.
    if (!(await recordings.remove(recordingId)) && !(await skills.find(skillId))) {
      throw new Problem("not_found");
    }
    return addWrittenSkill(entry, actor, skillId, written);
  });

export const discardRecording = (
  { database }: Runtime,
  actor: Actor,
  { workspaceId, recordingId }: Saved,
): Promise<null> =>
  enter(database, { userId: actor.id, workspaceId }, async ({ records }) => {
    await records.recordings.remove(recordingId);
    return null;
  });
