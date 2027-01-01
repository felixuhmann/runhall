import { randomUUID } from "node:crypto";
import { isPlanPause, isUnderWay, mayChangeModel, modelKey } from "@company/shared";
import type { Conversation, PauseReason, SayInput, ThreadModel } from "@company/shared";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { enter } from "../../database/gate.ts";
import type { Entry } from "../../database/gate.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { Problem } from "../../platform/problem.ts";
import { agentFor, checkAgent } from "../agents/agents.service.ts";
import { leaveDevice } from "../devices/calls.service.ts";
import { isOnDevice } from "../devices/devices.rules.ts";
import { filesToSend } from "../files/files.service.ts";
import { openPlace, refuse } from "../models/open-model.service.ts";
import { closeQuestions } from "../runs/decide.service.ts";
import { transition } from "../runs/tasks.service.ts";
import { checkStarted } from "./ask.service.ts";
import { handOff, isSameWords } from "./asked.rules.ts";
import { describe } from "./conversations.service.ts";
import { addressed } from "./mentions.service.ts";
import type { Target, WorkOn } from "./threads.rules.ts";

const isForPerson = (reason: PauseReason) =>
  typeof reason === "object" && reason.kind === "weekly_budget_used_up";

/** Whether a thread may go from its `current` model to the one that was `picked`. */
async function mayMove(
  runtime: Runtime,
  { records, workspace }: Pick<Entry, "records" | "workspace">,
  conversationId: string,
  { current, picked }: { current: ThreadModel | null | undefined; picked: ThreadModel },
  {
    reason,
    isNext,
    ...whose
  }: {
    personId: string;
    privateTo: string | null;
    reason: PauseReason | null;
    isNext: boolean;
  },
): Promise<boolean> {
  const isWithdrawn =
    isOnDevice(current) &&
    "refusal" in
      (await openPlace(runtime, { records, workspace }, current, { ...whose, isKept: true }));
  const isBack =
    isNext && isOnDevice(picked) && (await records.events.hasLeftDevice(conversationId));
  if (isOnDevice(current) && !isOnDevice(picked)) {
    return isNext && isWithdrawn;
  }
  return isWithdrawn || isBack || mayChangeModel(reason);
}

/**
 * Whether a refusal keeps a thread from going on. A paused one goes on once when the budget of its
 * person is what stops it now, or no longer. The worker pauses it again for the current reason, which
 * decides whether another model helps.
 */
const isStopped = (refusal: Parameters<typeof refuse>[0], reason: PauseReason | null) =>
  reason === null || typeof refusal === "string" || isForPerson(refusal) === isForPerson(reason);

/**
 * Under the thread lock, check the model and both budgets without leaving this transaction, for work
 * that counts for `personId`. A thread without a model takes the one that comes along, and so does
 * one that paused for a `reason` that allows it or whose device no longer offers its model. Work that
 * is not done goes from a device only to another one. `continueOnCompany` does the rest, because the
 * workspace pays then. One that went on without a device can take one with its next message. Returns
 * the name of the device that the thread leaves for a model of the workspace, if it does.
 */
async function checkAllowed(
  runtime: Runtime,
  { records, workspace }: Entry,
  conversationId: string,
  personId: string,
  model?: ThreadModel,
  { reason, isNext = false }: { reason: PauseReason | null; isNext?: boolean } = { reason: null },
): Promise<string | null> {
  const { threads } = records;
  const thread = await threads.thread(conversationId);
  const current = thread?.model;
  const picked = model ?? current;
  if (!picked) {
    throw new Problem("model_removed");
  }
  const privateTo = thread?.privateTo ?? null;
  const isKept = current ? modelKey(current) === modelKey(picked) : false;
  const whose = { personId, privateTo };
  const found = await openPlace(runtime, { records, workspace }, picked, { ...whose, isKept });
  if ("refusal" in found && isStopped(found.refusal, reason)) {
    throw refuse(found.refusal);
  }
  if (isKept) {
    return null;
  }
  const isAllowed = await mayMove(
    runtime,
    { records, workspace },
    conversationId,
    { current, picked },
    { ...whose, reason, isNext },
  );
  if (current && !isAllowed) {
    throw new Problem("changed_elsewhere");
  }
  if (!(await threads.pickModel(conversationId, picked))) {
    throw new Problem("model_removed");
  }
  return isOnDevice(current) && !isOnDevice(picked) ? (thread?.device ?? null) : null;
}

export type HeldRun = NonNullable<Awaited<ReturnType<WorkspaceRecords["runs"]["hold"]>>>;
/** Without a text they only continue a pause. */
type Words = Parameters<WorkspaceRecords["runs"]["continue"]>[1];

export async function continuePaused(
  runtime: Runtime,
  entry: Entry,
  conversationId: string,
  run: HeldRun,
  words: Words,
  model?: ThreadModel,
) {
  const { records } = entry;
  const { runs, turns } = records;
  const going = [{ id: conversationId, run, said: words }];
  const isPaid = isPlanPause(run.reason) && run.reason.because === "extra_usage";
  // The person says it once for everything that paused because the plan began to cost extra. All locks
  // on runs come first, as in `continueTask`.
  for (const id of isPaid ? await turns.paidPauses(conversationId) : []) {
    const other = id === conversationId ? undefined : await runs.hold(id);
    if (other?.status === "paused") {
      const said = {
        ...words,
        id: randomUUID(),
        text: null,
        delegateTo: null,
        skillIds: [],
        files: [],
      };
      going.push({ id, run: other, said });
    }
  }
  await checkAllowed(runtime, entry, conversationId, run.forId, model, { reason: run.reason });
  for (const { id, run: paused, said } of going) {
    const edge = await records.tasks.of(id);
    await transition(records, id, () =>
      runs.continue(
        { conversationId: id, runId: paused.id, claim: paused.claim, reason: paused.reason },
        said,
        edge && !edge.endedAt ? paused.requestId : undefined,
      ),
    );
  }
  if (isPaid) {
    await turns.mayCostExtra(conversationId);
  }
}

/**
 * Brings new words to a thread whose run is held: they go on from a pause, reach the work under way,
 * or begin the next run.
 */
async function deliver(
  runtime: Runtime,
  entry: Entry,
  conversationId: string,
  run: HeldRun,
  agentId: string,
  words: Words,
  model?: ThreadModel,
) {
  const { records } = entry;
  const { runs, events } = records;
  const { text, by, ...rest } = words;
  const runId = run.id;
  if (text !== null) {
    await closeQuestions(records, { conversationId, runId });
  }
  if (run.status === "paused") {
    await continuePaused(runtime, entry, conversationId, run, words, model);
  } else if (text !== null && isUnderWay(run.status)) {
    if (model) {
      await checkAllowed(runtime, entry, conversationId, run.forId, model);
    }
    await runs.setHandOffs(runId, 0);
    await runs.addMessage(
      { conversationId, runId },
      { ...rest, text, by, for: null, routineId: null },
    );
  } else if (text !== null) {
    const next = { conversationId, runId: randomUUID() };
    const device = await checkAllowed(runtime, entry, conversationId, by, model, {
      reason: null,
      isNext: true,
    });
    if (device !== null) {
      await leaveDevice(records, { conversationId, runId });
    }
    const { number } = await agentFor(entry, agentId);
    const edge = await records.tasks.of(conversationId);
    await transition(records, conversationId, () =>
      runs.followUp(
        { userId: by, version: number },
        next,
        { ...rest, text },
        edge && !edge.endedAt ? run.requestId : undefined,
      ),
    );
    if (device !== null && model && !isOnDevice(model)) {
      const from = { runId, claim: run.claim };
      const content = { id: randomUUID(), by, from, device, picked: model };
      await events.append(next, { kind: "company", content });
    }
  }
}

export async function say(
  runtime: Runtime,
  actor: Actor,
  { workspaceId, conversationId }: Target,
  { id, text, files, skills, model, mention }: SayInput,
): Promise<Conversation> {
  const { database } = runtime;
  const request = { userId: actor.id, workspaceId };
  await database.queue.ready();
  return enter(database, { ...request, lock: "shared" }, async (entry) => {
    const { records } = entry;
    const { runs, threads, events } = records;
    await records.turns.holdTree(conversationId);
    const run = await runs.hold(conversationId);
    const thread = await threads.thread(conversationId);
    if (!run || !thread) {
      throw new Problem("not_found");
    }
    const { id: runId } = run;
    const said = await events.said(conversationId, id);
    if (said && !isSameWords(said, actor.id, { text, files, mention })) {
      throw new Problem("already_created");
    }
    const sent = said ? [] : await filesToSend(records, actor.id, conversationId, files);
    await records.files.send(conversationId, sent);
    const to = await addressed(records, thread.agent.id, thread.shared, text, mention);
    if (text !== null && to.length > 0) {
      if (!said) {
        await events.addNote(
          { conversationId, runId },
          { id, text, by: actor.id, for: null, to, files: sent },
        );
      }
      return describe(runtime.tools, records, conversationId);
    }
    // The browser may not know that its message arrived before the pause, and wants to continue. Only
    // Continue does that once a plan or key failed, because the next request may cost its person money.
    const isContinue =
      !said ||
      (!isPlanPause(run.reason) &&
        said.kind === "message" &&
        said.runId === runId &&
        !(await events.hasContinuedAfter({ conversationId, runId }, said.position)));
    if (!said && skills.length > 0) {
      await checkStarted(records, skills, thread.agent);
    }
    if (isContinue) {
      const words = said
        ? { id: randomUUID(), text: null, delegateTo: null, skillIds: [] }
        : { id, text, delegateTo: handOff(mention), skillIds: skills };
      await deliver(
        runtime,
        entry,
        conversationId,
        run,
        thread.agent.id,
        { ...words, by: actor.id, files: sent },
        model,
      );
    }
    return describe(runtime.tools, records, conversationId);
  });
}

/**
 * Gives an agent a message in its thread for an issue, a company or a deal. `held` is that thread, or
 * undefined before there is one. Whoever calls this saves what the message is about in the same
 * transaction, so a refusal here takes that back too.
 */
export async function sendOnWork(
  runtime: Runtime,
  entry: Entry,
  actor: Actor,
  { agentId, text, about }: { agentId: string; text: string; about: { on: WorkOn; title: string } },
  held: { conversationId: string; run: HeldRun } | undefined,
) {
  await checkAgent(entry, agentId);
  const { number, kind, model } = await agentFor(entry, agentId);
  const plain = { delegateTo: null, skillIds: [], files: [] };
  if (held) {
    const words = { id: randomUUID(), text, by: actor.id, ...plain };
    const thread = await entry.records.threads.thread(held.conversationId);
    // A shared thread whose model was removed goes on with the one that the agent has now. One of a
    // person may have lost their device, and never moves to a model of the workspace by itself.
    const own = thread?.shared && !thread.model ? (model ?? undefined) : undefined;
    await deliver(runtime, entry, held.conversationId, held.run, agentId, words, own);
    return;
  }
  const isShared = kind === "public";
  const found = await openPlace(runtime, entry, model, {
    personId: actor.id,
    privateTo: isShared ? null : actor.id,
    isKept: false,
  });
  if ("refusal" in found) {
    throw refuse(found.refusal);
  }
  const isAsked = await entry.records.runs.ask(
    { userId: actor.id, version: number },
    { conversationId: randomUUID(), runId: randomUUID() },
    {
      agent: { id: agentId, kind },
      isShared,
      question: text,
      note: null,
      picked: found.ask.picked,
      about,
      ...plain,
    },
  );
  if (!isAsked) {
    throw new Problem("model_removed");
  }
}
