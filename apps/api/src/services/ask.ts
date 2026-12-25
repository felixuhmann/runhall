import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { conversation as conversationContract, isUnderWay } from "@company/shared";
import type { AskInput, ContinueInput, Conversation, MessageInput } from "@company/shared";
import { toScreen, usedBy } from "../domain/run.ts";
import type { WorkspaceRecords } from "../repositories/workspace-records.ts";
import { enter } from "./gate.ts";
import { findAskModel } from "./models.ts";
import { Problem } from "./problem.ts";
import type { Actor, Runtime } from "./runtime.ts";

interface Target {
  workspaceId: string;
  conversationId: string;
}

const POLL_MS = 300;

async function describe(
  { runs }: WorkspaceRecords,
  conversationId: string,
  after?: number,
): Promise<Conversation> {
  const run = await runs.latest(conversationId);
  if (!run) {
    throw new Problem("not_found");
  }
  // What a run used is added up once, when it is no longer under way.
  const isOpen = isUnderWay(run.status);
  const events = await runs.events(conversationId, isOpen ? after : 0);
  const own = events.filter(({ runId }) => runId === run.id);
  return conversationContract.parse({
    id: conversationId,
    events: events.filter(({ position }) => position > (after ?? 0)).map(toScreen),
    run: { ...run, used: isOpen ? null : usedBy(own, run.cutOff) },
  });
}

/** Why nobody can ask or continue right now. */
async function refusalOf(runtime: Runtime, userId: string, workspaceId: string) {
  const ask = await findAskModel(runtime, userId, workspaceId);
  if (!ask) {
    return "no_model";
  }
  return ask.isBudgetUsedUp ? "budget_used_up" : null;
}

export async function ask(
  runtime: Runtime,
  actor: Actor,
  { workspaceId, conversationId }: Target,
  { question }: AskInput,
): Promise<Conversation> {
  const { database } = runtime;
  const refusal = await refusalOf(runtime, actor.id, workspaceId);
  await database.queue.ready();
  return enter(database, { userId: actor.id, workspaceId, lock: "shared" }, async ({ records }) => {
    const { runs } = records;
    if (refusal && !(await runs.latest(conversationId))) {
      throw new Problem(refusal);
    }
    await runs.ask(actor.id, { conversationId, runId: randomUUID() }, question);
    const conversation = await describe(records, conversationId);
    const [first] = conversation.events;
    if (first?.kind !== "question" || first.text !== question) {
      throw new Problem("already_created");
    }
    return conversation;
  });
}

/** The latest run, which stays as it is until the transaction ends. */
type HeldRun = NonNullable<Awaited<ReturnType<WorkspaceRecords["runs"]["hold"]>>>;

/** Adds what the person says once, whatever `add` does with the run. */
function say(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, conversationId }: Target,
  { id, text }: ContinueInput,
  add: (runs: WorkspaceRecords["runs"], run: HeldRun) => Promise<void>,
): Promise<Conversation> {
  return enter(database, { userId: actor.id, workspaceId }, async ({ records }) => {
    const { runs } = records;
    const run = await runs.hold(conversationId);
    if (!run) {
      throw new Problem("not_found");
    }
    const said = await runs.said(conversationId, id);
    if (!said) {
      await add(runs, run);
    } else if (!("text" in said.content) || said.content.text !== text) {
      throw new Problem("already_created");
    }
    return describe(records, conversationId);
  });
}

const addMessage =
  (conversationId: string, message: MessageInput) =>
  (runs: WorkspaceRecords["runs"], { id: runId, status }: HeldRun) => {
    if (status === "complete" || status === "stopped") {
      throw new Problem("run_ended");
    }
    return runs.addMessage({ conversationId, runId }, message);
  };

export const sendMessage = (
  runtime: Runtime,
  actor: Actor,
  target: Target,
  message: MessageInput,
): Promise<Conversation> =>
  say(runtime, actor, target, message, addMessage(target.conversationId, message));

export async function continueRun(
  runtime: Runtime,
  actor: Actor,
  target: Target,
  { id, text }: ContinueInput,
): Promise<Conversation> {
  const { conversationId } = target;
  const refusal = await refusalOf(runtime, actor.id, target.workspaceId);
  await runtime.database.queue.ready();
  return say(runtime, actor, target, { id, text }, async (runs, run) => {
    if (run.status === "paused") {
      if (refusal) {
        throw new Problem(refusal);
      }
      const { id: runId, claim, reason } = run;
      await runs.continue(actor.id, { conversationId, runId, claim, reason }, { id, text });
    } else if (text !== null) {
      await addMessage(conversationId, { id, text })(runs, run);
    }
  });
}

export function readConversation(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, conversationId }: Target,
  after?: number,
): Promise<Conversation> {
  return enter(database, { userId: actor.id, workspaceId }, ({ records }) =>
    describe(records, conversationId, after),
  );
}

export function stopRun(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, conversationId }: Target,
): Promise<Conversation> {
  return enter(database, { userId: actor.id, workspaceId }, async ({ records }) => {
    await records.runs.stop(conversationId);
    return describe(records, conversationId);
  });
}

/** Every look checks access again. */
export async function* followConversation(
  runtime: Runtime,
  actor: Actor,
  target: Target,
  { after, signal }: { after: number; signal: AbortSignal },
): AsyncGenerator<{ position: number; conversation: Conversation }> {
  let position = after;
  let shown = "";
  while (!signal.aborted) {
    const conversation = await readConversation(runtime, actor, target, position);
    const { events, run } = conversation;
    position = events.at(-1)?.position ?? position;
    const state = JSON.stringify(run);
    if (events.length > 0 || state !== shown) {
      shown = state;
      yield { position, conversation };
    }
    if (!isUnderWay(run.status)) {
      return;
    }
    await sleep(POLL_MS, undefined, { signal }).catch(() => undefined);
  }
}
