import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { conversation as conversationContract, isUnderWay } from "@company/shared";
import type {
  AskInput,
  AskModel,
  Conversation,
  SayInput,
  Mention,
  MentionChoice,
  StepResults,
  StopInput,
} from "@company/shared";
import { jobOf } from "../domain/agent.ts";
import { namedIn, resultsIn, toScreen, usedBy } from "../domain/run.ts";
import type { WorkspaceRecords } from "../repositories/workspace-records.ts";
import { agentFor } from "./agents.ts";
import { filesToSend, isSameFiles } from "./files.ts";
import { enter } from "./gate.ts";
import type { Entry } from "./gate.ts";
import { closeQuestions, visibleRequests } from "./requests.ts";
import { findDefaultModel, findModel, isSame, openModel } from "./models.ts";
import { Problem } from "./problem.ts";
import { stopTree, transition, visibleTasks } from "./tasks.ts";
import type { Actor, Runtime } from "./runtime.ts";

interface Target {
  workspaceId: string;
  conversationId: string;
}

const POLL_MS = 300;
/** How often a shared thread is looked at while nothing runs, because someone else can write. */
const IDLE_POLL_MS = 2000;

const beginsRun = new Set(["question", "results", "decided"]);

export async function describe(
  records: WorkspaceRecords,
  conversationId: string,
  after = 0,
): Promise<Conversation> {
  const { runs } = records;
  const all = await runs.list(conversationId);
  const latest = all.at(-1);
  const thread = await runs.thread(conversationId);
  if (!latest || !thread) {
    throw new Problem("not_found");
  }
  const news = await runs.events(conversationId, { after });
  // What a run used is added up from all its events, so only when one has begun or ended.
  const isGoingOn =
    after > 0 && isUnderWay(latest.status) && !news.some(({ event }) => beginsRun.has(event.kind));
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
  const screen = shown.flatMap((row) => toScreen(row) ?? []);
  const named = [
    ...namedIn(shown),
    ...screen.flatMap((event) =>
      event.kind === "result" && event.change?.kind === "note" ? [event.change.about] : [],
    ),
  ];
  return conversationContract.parse({
    id: conversationId,
    ...thread,
    tasks: thread.agent ? await visibleTasks(records, conversationId) : [],
    requests: thread.agent ? await visibleRequests(records, conversationId) : [],
    names: Object.fromEntries(await runs.names(named)),
    events: screen,
    earlier: earlier.toReversed(),
    run,
    isLookingBack: await runs.isLookBackPending(conversationId),
  });
}

/** The sender and the agent handing over the work must both be able to use the target. */
async function targets(records: WorkspaceRecords, agentId: string) {
  const mine = await records.agents.usable();
  const agent = mine.find((it) => it.id === agentId);
  if (!agent) {
    throw new Problem("not_found");
  }
  if (agent.kind === "private") {
    return mine;
  }
  const theirs = await records.actingAs({ agentId }, () => records.agents.usable());
  return mine.filter((it) => theirs.some(({ id }) => it.id === id));
}

export function listMentions(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, agentId }: { workspaceId: string; agentId: string },
): Promise<Array<MentionChoice>> {
  return enter(database, { workspaceId, userId: actor.id, lock: "shared" }, async ({ records }) => {
    const agents = await targets(records, agentId);
    const members = [];
    if (agents.some((it) => it.id === agentId && it.kind === "public")) {
      for (const member of await records.members()) {
        if (await records.actingAs(member.userId, () => records.agents.canUse(agentId))) {
          members.push(member);
        }
      }
    }
    return [
      ...agents.map(({ id, name, face, instructions }) => ({
        kind: "agent" as const,
        id,
        name,
        face,
        job: jobOf(instructions),
      })),
      ...members.map(({ userId, user }) => ({
        kind: "person" as const,
        id: userId,
        name: user.name,
        email: user.email,
      })),
    ];
  });
}

async function addressed(
  records: WorkspaceRecords,
  agentId: string | null,
  shared: boolean,
  text: string | null,
  mention: Mention | undefined,
) {
  if (!mention) {
    return [];
  }
  if (!text?.startsWith("@") || !agentId) {
    throw new Problem("invalid");
  }
  if (mention.kind === "agent") {
    if (!(await targets(records, agentId)).some(({ id }) => id === mention.id)) {
      throw new Problem("not_found");
    }
    return [];
  }
  if (!shared) {
    throw new Problem("invalid");
  }
  const member = (await records.members()).find(({ userId }) => userId === mention.id);
  if (!member) {
    throw new Problem("not_found");
  }
  const isReader = await records.actingAs(mention.id, () => records.agents.canUse(agentId));
  if (!isReader) {
    throw new Problem("not_a_reader", { people: [member.user.name] });
  }
  return [mention.id];
}

const handOff = (mention: Mention | undefined) => (mention?.kind === "agent" ? mention.id : null);

/** Whether a person can start these with a public agent, a private one or Ask. */
async function checkStarted(
  { skills }: WorkspaceRecords,
  skillIds: Array<string>,
  agent: { id: string; kind: "private" | "public" } | null,
) {
  if (!(await skills.areInUse(skillIds, agent))) {
    throw new Problem("skill_gone");
  }
}

export async function ask(
  runtime: Runtime,
  actor: Actor,
  { workspaceId, conversationId }: Target,
  { agentId, shared, question, files, skills, model, mention }: AskInput,
): Promise<Conversation> {
  const { database } = runtime;
  const request = { userId: actor.id, workspaceId };
  const agent = agentId
    ? await enter(database, { ...request, lock: "shared" }, (entry) => agentFor(entry, agentId))
    : null;
  // An agent without a model says so. It never works on the default of Ask instead.
  const found = await (model || agent
    ? findModel(
        runtime,
        { userId: actor.id },
        workspaceId,
        model ?? agent?.model ?? null,
        mention?.kind === "person",
      )
    : findDefaultModel(runtime, { userId: actor.id }, workspaceId));
  await database.queue.ready();
  return enter(database, { ...request, lock: "shared" }, async (entry) => {
    const { records } = entry;
    const { runs } = records;
    const current = agentId ? await agentFor(entry, agentId) : null;
    if (shared && current?.kind !== "public") {
      throw new Problem("invalid");
    }
    const recipients = await addressed(records, agentId, shared, question, mention);
    // The model has to come from the version that the run gets.
    const isMoved = !model && current?.number !== agent?.number;
    if ("refusal" in found || isMoved) {
      if ((await runs.list(conversationId)).length === 0) {
        throw new Problem("refusal" in found ? found.refusal : "changed_elsewhere");
      }
    } else {
      if (skills.length > 0 && (await runs.list(conversationId)).length === 0) {
        await checkStarted(
          records,
          skills,
          current && agentId ? { id: agentId, kind: current.kind } : null,
        );
      }
      const sent = await filesToSend(records, actor.id, conversationId, files);
      const isAsked = await runs.ask(
        { userId: actor.id, version: current?.number ?? null },
        { conversationId, runId: randomUUID() },
        {
          agent: current && agentId ? { id: agentId, kind: current.kind } : null,
          isShared: shared,
          question,
          files: sent,
          delegateTo: handOff(mention),
          skillIds: skills,
          note: recipients.length > 0 ? { id: randomUUID(), to: recipients } : null,
          picked: found.ask.picked,
        },
      );
      if (!isAsked) {
        throw new Problem("model_removed");
      }
      await records.files.send(conversationId, sent);
    }
    const conversation = await describe(records, conversationId);
    const [first] = conversation.events;
    if (
      (first?.kind !== "question" && first?.kind !== "note") ||
      (first.kind === "note") !== (mention?.kind === "person") ||
      (first.kind === "question" && first.delegateTo !== handOff(mention)) ||
      (mention?.kind === "person" && (first.kind !== "note" || !first.to.includes(mention.id))) ||
      first.text !== question ||
      first.by !== actor.id ||
      !isSameFiles(first.files, files) ||
      conversation.shared !== shared ||
      (conversation.agent?.id ?? null) !== agentId
    ) {
      throw new Problem("already_created");
    }
    return conversation;
  });
}

/** Under the thread lock, check the owner's model and budget without leaving this transaction. */
async function checkAllowed(
  runtime: Runtime,
  { records, workspace }: Entry,
  conversationId: string,
  model?: AskModel,
) {
  const { runs } = records;
  const current = (await runs.thread(conversationId))?.model;
  const picked = model ?? current;
  if (!picked) {
    throw new Problem("model_removed");
  }
  const found = await records.actingAs(workspace.ownerId, () =>
    openModel(runtime, records.models, workspace.id, picked),
  );
  if ("refusal" in found) {
    throw new Problem(found.refusal);
  }
  if (current && !isSame(current, picked)) {
    throw new Problem("changed_elsewhere");
  }
  if (!current && !(await runs.pickModel(conversationId, picked))) {
    throw new Problem("model_removed");
  }
}

async function continuePaused(
  runtime: Runtime,
  entry: Entry,
  conversationId: string,
  run: NonNullable<Awaited<ReturnType<WorkspaceRecords["runs"]["hold"]>>>,
  words: Parameters<WorkspaceRecords["runs"]["continue"]>[1],
  model?: AskModel,
) {
  await checkAllowed(runtime, entry, conversationId, model);
  const { records } = entry;
  const edge = await records.tasks.of(conversationId);
  await transition(records, conversationId, () =>
    records.runs.continue(
      { conversationId, runId: run.id, claim: run.claim, reason: run.reason },
      words,
      edge && !edge.endedAt ? run.requestId : undefined,
    ),
  );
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
    const { runs } = records;
    const run = await runs.hold(conversationId);
    if (!run) {
      throw new Problem("not_found");
    }
    const { id: runId, status } = run;
    const said = await runs.said(conversationId, id);
    if (
      said &&
      (!("by" in said.content && "text" in said.content && "files" in said.content) ||
        said.content.by !== actor.id ||
        said.content.text !== text ||
        !isSameFiles(said.content.files, files) ||
        (said.kind === "note") !== (mention?.kind === "person") ||
        ("delegateTo" in said.content ? said.content.delegateTo : null) !== handOff(mention) ||
        (mention?.kind === "person" &&
          (said.kind !== "note" || !said.content.to.includes(mention.id))))
    ) {
      throw new Problem("already_created");
    }
    const sent = said ? [] : await filesToSend(records, actor.id, conversationId, files);
    await records.files.send(conversationId, sent);
    const thread = await runs.thread(conversationId);
    const to = await addressed(
      records,
      thread?.agent?.id ?? null,
      thread?.shared ?? false,
      text,
      mention,
    );
    if (text !== null && to.length > 0) {
      if (!said) {
        await runs.addNote(
          { conversationId, runId },
          { id, text, by: actor.id, for: null, to, files: sent },
        );
      }
      return describe(records, conversationId);
    }
    // The browser may not know that its message arrived before the pause, and wants to continue.
    const isContinue =
      !said ||
      (said.kind === "message" &&
        said.runId === runId &&
        !(await runs.hasContinuedAfter({ conversationId, runId }, said.position)));
    if (!said && skills.length > 0) {
      await checkStarted(records, skills, thread?.agent ?? null);
    }
    if (status === "paused" && isContinue) {
      const words = said
        ? { id: randomUUID(), text: null, delegateTo: null, skillIds: [] }
        : { id, text, delegateTo: handOff(mention), skillIds: skills };
      if (words.text !== null) {
        await closeQuestions(records, { conversationId, runId });
      }
      await continuePaused(
        runtime,
        entry,
        conversationId,
        run,
        { ...words, by: actor.id, files: sent },
        model,
      );
    } else if (!said && text !== null) {
      await closeQuestions(records, { conversationId, runId });
      if (isUnderWay(status)) {
        if (model) {
          await checkAllowed(runtime, entry, conversationId, model);
        }
        await runs.setHandOffs(runId, 0);
        await runs.addMessage(
          { conversationId, runId },
          {
            id,
            text,
            by: actor.id,
            for: null,
            delegateTo: handOff(mention),
            skillIds: skills,
            files: sent,
          },
        );
      } else {
        await checkAllowed(runtime, entry, conversationId, model);
        const agent = thread?.agent;
        const version = agent ? (await agentFor(entry, agent.id)).number : null;
        const edge = await records.tasks.of(conversationId);
        await transition(records, conversationId, () =>
          runs.followUp(
            { userId: actor.id, version },
            { conversationId, runId: randomUUID() },
            { id, text, delegateTo: handOff(mention), skillIds: skills, files: sent },
            edge && !edge.endedAt ? run.requestId : undefined,
          ),
        );
      }
    }
    return describe(records, conversationId);
  });
}

export function readConversation(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, conversationId }: Target,
  after?: number,
): Promise<Conversation> {
  return enter(database, { userId: actor.id, workspaceId, isSnapshot: true }, ({ records }) =>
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

export function stopTask(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, conversationId, taskId }: Target & { taskId: string },
) {
  return enter(database, { userId: actor.id, workspaceId, lock: true }, async ({ records }) => {
    if (!(await records.runs.thread(conversationId))) {
      throw new Problem("not_found");
    }
    const edge = await records.tasks.find(taskId);
    if (edge?.callerConversationId === conversationId && edge.conversationId && !edge.endedAt) {
      await stopTree(records, edge.conversationId);
    }
    return describe(records, conversationId);
  });
}

/**
 * Goes on with what waits for a person in a task or below it, for whoever can continue the thread
 * that handed the task over. They may not be able to open the thread that is paused, so each one
 * is continued as its own reader. A thread whose model was removed stays paused, because someone
 * has to pick another model there.
 */
export async function continueTask(
  runtime: Runtime,
  actor: Actor,
  { workspaceId, conversationId, taskId }: Target & { taskId: string },
) {
  const { database } = runtime;
  await database.queue.ready();
  return enter(database, { userId: actor.id, workspaceId, lock: "shared" }, async (entry) => {
    const { records } = entry;
    const { runs, tasks } = records;
    if (!(await runs.thread(conversationId))) {
      throw new Problem("not_found");
    }
    const edge = await tasks.find(taskId);
    const threads =
      edge?.callerConversationId === conversationId && edge.conversationId && !edge.endedAt
        ? [edge.conversationId]
        : [];
    const paused: Array<string> = [];
    for (const id of threads) {
      await records.asThreadReader(id, async () => {
        if ((await runs.latest(id))?.run.status === "paused") {
          paused.push(id);
          return;
        }
        const below = await tasks.open(id);
        threads.push(
          ...below.flatMap((it) =>
            it.state === "waiting" && it.conversationId ? [it.conversationId] : [],
          ),
        );
      });
    }
    // An agent that writes into another thread holds two as well, in the same order. All locks on runs
    // come first, because whoever continues one also wakes the threads above it.
    const held = [];
    for (const id of paused.toSorted()) {
      const run = await records.asThreadReader(id, () => runs.hold(id));
      if (run?.status === "paused") {
        held.push({ id, run });
      }
    }
    for (const { id, run } of held) {
      const words = {
        id: randomUUID(),
        text: null,
        delegateTo: null,
        skillIds: [],
        by: actor.id,
        files: [],
      };
      await records.asThreadReader(id, () => continuePaused(runtime, entry, id, run, words));
    }
    return describe(records, conversationId);
  });
}

/** Milliseconds for a call that is out, such as a command, to come back with what it did. */
const LAST_ANSWER_MS = 3000;

export async function stopRun(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, conversationId }: Target,
  { runId }: StopInput,
): Promise<Conversation> {
  const request = { userId: actor.id, workspaceId };
  await enter(database, { ...request, lock: true }, ({ records }) =>
    stopTree(records, conversationId, runId),
  );
  // Nobody follows a thread that has ended, so whoever stopped it gets the last answer from here.
  const until = Date.now() + LAST_ANSWER_MS;
  for (;;) {
    const stopped = await enter(database, { ...request, lock: "shared" }, async ({ records }) =>
      Date.now() < until && (await records.runs.isAwaited(conversationId))
        ? null
        : describe(records, conversationId),
    );
    if (stopped) {
      return stopped;
    }
    await sleep(POLL_MS);
  }
}

/**
 * Every look checks access again, so the stream ends for someone who lost a role or left. A shared
 * thread is followed while nothing runs too, with a look at its last position and status only. So
 * is one with an open card, which can be decided in another window.
 * A look that finds nothing new yields null, also while a model says nothing, so that whoever sends
 * can check the session as well.
 */
export async function* followConversation(
  runtime: Runtime,
  actor: Actor,
  target: Target,
  { after, signal }: { after: number; signal: AbortSignal },
): AsyncGenerator<{ position: number; conversation: Conversation } | null> {
  const request = { userId: actor.id, workspaceId: target.workspaceId, isSnapshot: true };
  let position = after;
  let shown = "";
  let quiet: Pick<Conversation, "run" | "isLookingBack"> | null = null;
  while (!signal.aborted) {
    const conversation = await enter(runtime.database, request, async ({ records }) => {
      const latest = await records.runs.latest(target.conversationId);
      if (!latest) {
        throw new Problem("not_found");
      }
      if (
        quiet &&
        latest.position === position &&
        latest.run.status === quiet.run.status &&
        (await records.runs.isLookBackPending(target.conversationId)) === quiet.isLookingBack
      ) {
        return null;
      }
      const news = await describe(records, target.conversationId, position);
      // Not every event is shown, so the last one of these may not be the last.
      position = Math.max(latest.position, news.events.at(-1)?.position ?? 0);
      return news;
    });
    if (conversation) {
      const { events, run, isLookingBack } = conversation;
      const state = JSON.stringify([run, conversation.tasks, conversation.requests, isLookingBack]);
      if (events.length > 0 || state !== shown) {
        shown = state;
        yield { position, conversation };
      } else {
        yield null;
      }
      const active = isUnderWay(run.status) || conversation.tasks.some((it) => it.open);
      const waits = conversation.requests.some(({ state }) => state === "open");
      if (!active && !waits && !isLookingBack && !conversation.shared) {
        return;
      }
      quiet = active ? null : conversation;
    } else {
      yield null;
    }
    await sleep(quiet ? IDLE_POLL_MS : POLL_MS, undefined, { signal }).catch(() => undefined);
  }
}
