import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { conversation as conversationContract, isUnderWay } from "@company/shared";
import type {
  AskInput,
  Conversation,
  ConversationList,
  ConversationsInput,
  SayInput,
  StepResults,
  StopInput,
} from "@company/shared";
import { namedIn, noteTo, resultsIn, toScreen, usedBy } from "../domain/run.ts";
import type { WorkspaceRecords } from "../repositories/workspace-records.ts";
import { agentFor } from "./agents.ts";
import { enter } from "./gate.ts";
import { findDefaultModel, findModel, isSame } from "./models.ts";
import { Problem } from "./problem.ts";
import type { Actor, Runtime } from "./runtime.ts";

interface Target {
  workspaceId: string;
  conversationId: string;
}

const POLL_MS = 300;
/** How often a shared thread is looked at while nothing runs, because someone else can write. */
const IDLE_POLL_MS = 2000;

/** How many conversations a list has at a time. */
const LIST_LENGTH = 20;

async function describe(
  { runs }: WorkspaceRecords,
  conversationId: string,
  after = 0,
): Promise<Conversation> {
  const all = await runs.list(conversationId);
  const latest = all.at(-1);
  const thread = await runs.thread(conversationId);
  if (!latest || !thread) {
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
  const shown = news.filter(({ runId }) => known.has(runId));
  return conversationContract.parse({
    id: conversationId,
    ...thread,
    names: Object.fromEntries(await runs.names(namedIn(shown))),
    events: shown.map(toScreen),
    earlier: earlier.toReversed(),
    run,
  });
}

/**
 * The teammates that words in a shared thread are for. Nobody when they are for the agent. Everyone
 * named has to be able to open the thread. Otherwise the words would look delivered to someone who
 * never sees them, so they are refused with the names, and the writer decides.
 */
async function teammatesIn(records: WorkspaceRecords, agentId: string, said: string) {
  if (!said.startsWith("@")) {
    return [];
  }
  const members = (await records.members()).map(({ userId, user }) => ({
    id: userId,
    name: user.name,
  }));
  const to = noteTo(members, said);
  const people = [];
  for (const { id, name } of members.filter((member) => to.includes(member.id))) {
    const isReader = await records.actingAs(
      id,
      async () => (await records.agents.find(agentId))?.canUse ?? false,
    );
    if (!isReader) {
      people.push(name);
    }
  }
  if (people.length > 0) {
    throw new Problem("not_a_reader", { people });
  }
  return to;
}

export async function ask(
  runtime: Runtime,
  actor: Actor,
  { workspaceId, conversationId }: Target,
  { agentId, shared, question, model }: AskInput,
): Promise<Conversation> {
  const { database } = runtime;
  const request = { userId: actor.id, workspaceId };
  const agent = agentId
    ? await enter(database, { ...request, lock: "shared" }, (entry) =>
        agentFor(entry, actor, agentId),
      )
    : null;
  const to =
    shared && agentId
      ? await enter(database, { ...request, lock: "shared" }, ({ records }) =>
          teammatesIn(records, agentId, question),
        )
      : [];
  // An agent without a model says so. It never works on the default of Ask instead.
  const found = await (model || agent
    ? findModel(
        runtime,
        { userId: actor.id },
        workspaceId,
        model ?? agent?.model ?? null,
        to.length > 0,
      )
    : findDefaultModel(runtime, { userId: actor.id }, workspaceId));
  await database.queue.ready();
  return enter(database, { ...request, lock: "shared" }, async (entry) => {
    const { records } = entry;
    const { runs } = records;
    const current = agentId ? await agentFor(entry, actor, agentId) : null;
    if (shared && current?.kind !== "public") {
      throw new Problem("invalid");
    }
    // The model has to come from the version that the run gets.
    const isMoved = !model && current?.number !== agent?.number;
    if ("refusal" in found || isMoved) {
      if ((await runs.list(conversationId)).length === 0) {
        throw new Problem("refusal" in found ? found.refusal : "changed_elsewhere");
      }
    } else {
      const isAsked = await runs.ask(
        { userId: actor.id, version: current?.number ?? null },
        { conversationId, runId: randomUUID() },
        {
          agent: current && agentId ? { id: agentId, kind: current.kind } : null,
          isShared: shared,
          question,
          note: to.length > 0 ? { id: randomUUID(), to } : null,
          picked: found.ask.picked,
        },
      );
      if (!isAsked) {
        throw new Problem("model_removed");
      }
    }
    const conversation = await describe(records, conversationId);
    const [first] = conversation.events;
    if (
      (first?.kind !== "question" && first?.kind !== "note") ||
      first.text !== question ||
      first.by !== actor.id ||
      conversation.shared !== shared ||
      (conversation.agent?.id ?? null) !== agentId
    ) {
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
  const kept = await enter(database, request, ({ records }) => records.runs.thread(conversationId));
  const found = await findModel(
    runtime,
    { userId: actor.id },
    workspaceId,
    model ?? kept?.model ?? null,
  );
  await database.queue.ready();
  return enter(database, { ...request, lock: "shared" }, async (entry) => {
    const { records } = entry;
    const { runs } = records;
    /** The thread keeps its model. Only one that was removed is replaced, and never by itself. */
    const checkAllowed = async () => {
      if ("refusal" in found) {
        throw new Problem(found.refusal);
      }
      const current = (await runs.thread(conversationId))?.model;
      if (current && !isSame(current, found.ask.picked)) {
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
    if (
      said &&
      (!("by" in said.content) || said.content.by !== actor.id || said.content.text !== text)
    ) {
      throw new Problem("already_created");
    }
    const thread = await runs.thread(conversationId);
    const to =
      text !== null && thread?.shared && thread.agent
        ? await teammatesIn(records, thread.agent.id, text)
        : [];
    if (text !== null && to.length > 0) {
      if (!said) {
        await runs.addNote({ conversationId, runId }, { id, text, by: actor.id, to });
      }
      return describe(records, conversationId);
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
      await runs.continue({ conversationId, runId, claim, reason }, { ...words, by: actor.id });
    } else if (!said && text !== null) {
      if (isUnderWay(status)) {
        if (model) {
          await checkAllowed();
        }
        await runs.addMessage({ conversationId, runId }, { id, text, by: actor.id });
      } else {
        await checkAllowed();
        const agent = thread?.agent;
        const version = agent ? (await agentFor(entry, actor, agent.id)).number : null;
        await runs.followUp(
          { userId: actor.id, version },
          { conversationId, runId: randomUUID() },
          { id, text },
        );
      }
    }
    return describe(records, conversationId);
  });
}

/** Newest activity first. Row-level security leaves out what is only for others. */
export function listConversations(
  { database }: Runtime,
  actor: Actor,
  workspaceId: string,
  { agentId, after }: ConversationsInput,
): Promise<ConversationList> {
  return enter(database, { userId: actor.id, workspaceId }, async ({ records }) => {
    const found = await records.runs.conversations(actor.id, agentId, after, LIST_LENGTH + 1);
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
  return enter(database, { userId: actor.id, workspaceId, lock: "shared" }, ({ records }) =>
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

/**
 * Every look checks access again, so the stream ends for someone who lost a role or left. A shared
 * thread is followed while nothing runs too, with a look at its last position and status only.
 * A look that finds nothing new yields null, also while a model says nothing, so that whoever sends
 * can check the session as well.
 */
export async function* followConversation(
  runtime: Runtime,
  actor: Actor,
  target: Target,
  { after, signal }: { after: number; signal: AbortSignal },
): AsyncGenerator<{ position: number; conversation: Conversation } | null> {
  const request = { userId: actor.id, workspaceId: target.workspaceId, lock: "shared" } as const;
  let position = after;
  let shown = "";
  let quiet: Conversation["run"]["status"] | null = null;
  while (!signal.aborted) {
    const conversation = await enter(runtime.database, request, async ({ records }) => {
      if (quiet) {
        const latest = await records.runs.latest(target.conversationId);
        if (!latest) {
          throw new Problem("not_found");
        }
        if (latest.position === position && latest.run.status === quiet) {
          return null;
        }
      }
      return describe(records, target.conversationId, position);
    });
    if (conversation) {
      const { events, run } = conversation;
      position = events.at(-1)?.position ?? position;
      const state = JSON.stringify(run);
      if (events.length > 0 || state !== shown) {
        shown = state;
        yield { position, conversation };
      } else {
        yield null;
      }
      if (!isUnderWay(run.status) && !conversation.shared) {
        return;
      }
      quiet = isUnderWay(run.status) ? null : run.status;
    } else {
      yield null;
    }
    await sleep(quiet ? IDLE_POLL_MS : POLL_MS, undefined, { signal }).catch(() => undefined);
  }
}
