import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { conversation as conversationContract, isUnderWay } from "@company/shared";
import type { AskInput, Conversation } from "@company/shared";
import { toScreen } from "../domain/run.ts";
import type { WorkspaceRecords } from "../repositories/workspace-records.ts";
import { enter } from "./gate.ts";
import { findAskModel } from "./models.ts";
import { Problem } from "./problem.ts";
import type { Actor, Runtime } from "./runtime.ts";

interface Target {
  workspaceId: string;
  conversationId: string;
}

/** How often a stream looks for news. */
const POLL = 300;
/** A stream ends after this long, so that the next request checks the session again. */
const STREAM_TIME = 5 * 60 * 1000;

/** With only the events after a position. */
async function describe(
  { runs }: WorkspaceRecords,
  conversationId: string,
  after?: number,
): Promise<Conversation> {
  const run = await runs.latest(conversationId);
  if (!run) {
    throw new Problem("not_found");
  }
  const events = await runs.events(conversationId, after);
  return conversationContract.parse({
    id: conversationId,
    events: events.map(({ position, event }) => toScreen(position, event)),
    run,
  });
}

export async function ask(
  runtime: Runtime,
  actor: Actor,
  { workspaceId, conversationId }: Target,
  { question }: AskInput,
): Promise<Conversation> {
  const { database } = runtime;
  const hasModel = (await findAskModel(runtime, actor.id, workspaceId)) !== null;
  await database.queue.ready();
  return enter(database, { userId: actor.id, workspaceId, lock: "shared" }, async ({ records }) => {
    const { runs } = records;
    if (!hasModel && !(await runs.latest(conversationId))) {
      throw new Problem("no_model");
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

/**
 * The conversation now and after each change, with only the events that are new since the last one.
 * Every look checks access again.
 */
export async function* followConversation(
  runtime: Runtime,
  actor: Actor,
  target: Target,
  { after, signal }: { after: number; signal: AbortSignal },
): AsyncGenerator<{ position: number; conversation: Conversation }> {
  const endsAt = Date.now() + STREAM_TIME;
  let position = after;
  let shown = "";
  while (!signal.aborted && Date.now() < endsAt) {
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
    await sleep(POLL, undefined, { signal }).catch(() => undefined);
  }
}
