import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { conversation as conversationContract, isUnderWay } from "@company/shared";
import type {
  AskInput,
  AskModel,
  Conversation,
  ConversationList,
  ConversationsInput,
  SayInput,
  StepResults,
  StopInput,
} from "@company/shared";
import { resultsIn, toScreen, usedBy } from "../domain/run.ts";
import type { WorkspaceRecords } from "../repositories/workspace-records.ts";
import { enter } from "./gate.ts";
import { findDefaultModel, findModel } from "./models.ts";
import { Problem } from "./problem.ts";
import type { Actor, Runtime } from "./runtime.ts";

interface Target {
  workspaceId: string;
  conversationId: string;
}

const POLL_MS = 300;

const isSame = (one: AskModel, other: AskModel) =>
  one.connectionId === other.connectionId && one.model === other.model;
/** How many conversations a list has at a time. */
const LIST_LENGTH = 20;

async function describe(
  { runs }: WorkspaceRecords,
  conversationId: string,
  after = 0,
): Promise<Conversation> {
  const all = await runs.list(conversationId);
  const latest = all.at(-1);
  if (!latest) {
    throw new Problem("not_found");
  }
  const news = await runs.events(conversationId, after);
  // What a run used is added up from all its events, so only when one has begun or ended.
  const isGoingOn =
    after > 0 && isUnderWay(latest.status) && !news.some(({ event }) => event.kind === "question");
  const events = after > 0 && !isGoingOn ? await runs.events(conversationId) : news;
  const [run, ...earlier] = (isGoingOn ? [latest] : all.toReversed()).map((it) => ({
    ...it,
    used: isUnderWay(it.status)
      ? null
      : usedBy(
          events.filter(({ runId }) => runId === it.id),
          it.cutOff,
        ),
  }));
  // A follow-up can arrive between reading the runs and reading the events.
  const known = new Set(all.map(({ id }) => id));
  return conversationContract.parse({
    id: conversationId,
    model: await runs.model(conversationId),
    events: news.filter(({ runId }) => known.has(runId)).map(toScreen),
    earlier: earlier.toReversed(),
    run,
  });
}

export async function ask(
  runtime: Runtime,
  actor: Actor,
  { workspaceId, conversationId }: Target,
  { question, model }: AskInput,
): Promise<Conversation> {
  const { database } = runtime;
  const found = await (model
    ? findModel(runtime, actor.id, workspaceId, model)
    : findDefaultModel(runtime, actor.id, workspaceId));
  await database.queue.ready();
  return enter(database, { userId: actor.id, workspaceId, lock: "shared" }, async ({ records }) => {
    const { runs } = records;
    if ("refusal" in found) {
      if ((await runs.list(conversationId)).length === 0) {
        throw new Problem(found.refusal);
      }
    } else if (
      !(await runs.ask(actor.id, { conversationId, runId: randomUUID() }, question, found.picked))
    ) {
      throw new Problem("model_removed");
    }
    const conversation = await describe(records, conversationId);
    const [first] = conversation.events;
    if (first?.kind !== "question" || first.text !== question) {
      throw new Problem("already_created");
    }
    return conversation;
  });
}

export async function say(
  runtime: Runtime,
  actor: Actor,
  { workspaceId, conversationId }: Target,
  { id, text, model }: SayInput,
): Promise<Conversation> {
  const { database } = runtime;
  const request = { userId: actor.id, workspaceId };
  const kept = await enter(database, request, ({ records }) => records.runs.model(conversationId));
  const found = await findModel(runtime, actor.id, workspaceId, model ?? kept);
  await database.queue.ready();
  return enter(database, { ...request, lock: "shared" }, async ({ records }) => {
    const { runs } = records;
    /** The thread keeps its model. Only one that was removed is replaced, and never by itself. */
    const checkAllowed = async () => {
      if ("refusal" in found) {
        throw new Problem(found.refusal);
      }
      const current = await runs.model(conversationId);
      if (current && !isSame(current, found.picked)) {
        throw new Problem("changed_elsewhere");
      }
      if (!current && !(model && (await runs.pickModel(conversationId, model)))) {
        throw new Problem("model_removed");
      }
    };
    const run = await runs.hold(conversationId);
    if (!run) {
      throw new Problem("not_found");
    }
    const { id: runId, status, claim, reason } = run;
    const said = await runs.said(conversationId, id);
    if (said && (!("text" in said.content) || said.content.text !== text)) {
      throw new Problem("already_created");
    }
    // The browser may not know that its message arrived before the pause, and wants to continue.
    const isContinue =
      !said ||
      (said.kind === "message" &&
        said.runId === runId &&
        !(await runs.hasContinuedAfter({ conversationId, runId }, said.position)));
    if (status === "paused" && isContinue) {
      await checkAllowed();
      const words = said ? { id: randomUUID(), text: null } : { id, text };
      await runs.continue(actor.id, { conversationId, runId, claim, reason }, words);
    } else if (!said && text !== null) {
      if (isUnderWay(status)) {
        await runs.addMessage({ conversationId, runId }, { id, text });
      } else {
        await checkAllowed();
        await runs.followUp(actor.id, { conversationId, runId: randomUUID() }, { id, text });
      }
    }
    return describe(records, conversationId);
  });
}

/** Newest activity first. Row-level security leaves out what others asked. */
export function listConversations(
  { database }: Runtime,
  actor: Actor,
  workspaceId: string,
  { after }: ConversationsInput,
): Promise<ConversationList> {
  return enter(database, { userId: actor.id, workspaceId }, async ({ records }) => {
    const found = await records.runs.conversations(after, LIST_LENGTH + 1);
    const conversations = found
      .slice(0, LIST_LENGTH)
      .map(({ at, ...rest }) => ({ ...rest, at: at.toISOString() }));
    const last = conversations.at(-1);
    return {
      conversations,
      next: last && found.length > LIST_LENGTH ? { at: last.at, id: last.id } : null,
    };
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

/** What a step looked at stays as it was, also when the page has changed since. */
export function readStepResults(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, conversationId }: Target,
  position: number,
): Promise<StepResults> {
  return enter(database, { userId: actor.id, workspaceId }, async ({ records }) => {
    const event = await records.runs.event(conversationId, position);
    if (!event) {
      throw new Problem("not_found");
    }
    return { results: resultsIn(event) };
  });
}

export function stopRun(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, conversationId }: Target,
  { runId }: StopInput,
): Promise<Conversation> {
  return enter(database, { userId: actor.id, workspaceId }, async ({ records }) => {
    await records.runs.stop({ conversationId, runId });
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
    const { events, run, model } = conversation;
    position = events.at(-1)?.position ?? position;
    const state = JSON.stringify([run, model]);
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
