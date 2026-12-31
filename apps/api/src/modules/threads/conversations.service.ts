import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { isDeepStrictEqual } from "node:util";
import {
  conversation as conversationContract,
  isPlanPause,
  isUnderWay,
  mayChangeModel,
  modelKey,
} from "@company/shared";
import type {
  AskInput,
  CompanyInput,
  Conversation,
  SayInput,
  Mention,
  MentionChoice,
  PauseReason,
  StepResults,
  StopInput,
  ThreadModel,
} from "@company/shared";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { enter } from "../../database/gate.ts";
import type { Entry } from "../../database/gate.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { isProblem, Problem } from "../../platform/problem.ts";
import { jobOf } from "../agents/agents.rules.ts";
import { agentFor, checkAgent } from "../agents/agents.service.ts";
import { leaveDevice } from "../devices/calls.service.ts";
import { isOnDevice } from "../devices/devices.rules.ts";
import { isSameFiles } from "../files/files.rules.ts";
import { filesToSend } from "../files/files.service.ts";
import { findPlace, openPlace, refuse } from "../models/open-model.service.ts";
import { usedBy } from "../runs/context.rules.ts";
import { closeQuestions } from "../runs/decide.service.ts";
import { visibleRequests } from "../runs/requests.service.ts";
import { namedIn } from "../runs/runs.schemas.ts";
import { stopTree } from "../runs/stop.service.ts";
import { transition, visibleTasks } from "../runs/tasks.service.ts";
import { resultsIn, toScreen } from "../runs/timeline.rules.ts";
import type { AgentTools } from "../tools/registry.ts";
import type { WorkOn } from "./threads.rules.ts";

interface Target {
  workspaceId: string;
  conversationId: string;
}

const POLL_MS = 300;
/** How often a shared thread is looked at while nothing runs, because someone else can write. */
const IDLE_POLL_MS = 2000;

const beginsRun = new Set(["question", "routine", "results", "decided", "company"]);

export async function describe(
  tools: AgentTools,
  records: WorkspaceRecords,
  conversationId: string,
  after = 0,
): Promise<Conversation> {
  const { runs, threads, actors, lookBacks } = records;
  const all = await runs.list(conversationId);
  const latest = all.at(-1);
  const thread = await threads.thread(conversationId);
  if (!latest || !thread) {
    throw new Problem("not_found");
  }
  const news = await records.events.list(conversationId, { after });
  // What a run used is added up from all its events, so only when one has begun or ended.
  const isGoingOn =
    after > 0 && isUnderWay(latest.status) && !news.some(({ event }) => beginsRun.has(event.kind));
  const events = after > 0 && !isGoingOn ? await records.events.list(conversationId) : news;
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
      event.kind === "result" && event.change?.kind === "note"
        ? [event.change.about]
        : event.kind === "copied"
          ? [event.sharedBy]
          : [],
    ),
  ];
  return conversationContract.parse({
    id: conversationId,
    ...thread,
    tasks: await visibleTasks(records, conversationId),
    requests: await visibleRequests(tools, records, conversationId),
    names: Object.fromEntries(await actors.names(named)),
    events: screen,
    earlier: earlier.toReversed(),
    run,
    isLookingBack: await lookBacks.isLookBackPending(conversationId),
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
      for (const member of await records.members.list()) {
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
  agentId: string,
  shared: boolean,
  text: string | null,
  mention: Mention | undefined,
) {
  if (!mention) {
    return [];
  }
  if (!text?.startsWith("@")) {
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
  const member = (await records.members.list()).find(({ userId }) => userId === mention.id);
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

/** Whether a person can start these with a public or a private agent. */
async function checkStarted(
  { skills }: WorkspaceRecords,
  skillIds: Array<string>,
  agent: { id: string; kind: "private" | "public" },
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
  const agent = await enter(database, { ...request, lock: "shared" }, (entry) =>
    agentFor(entry, agentId),
  );
  // An agent without a model says so. It never works on the default model instead.
  const found = await findPlace(runtime, { userId: actor.id }, workspaceId, model ?? agent.model, {
    // A thread that opens with words for a teammate keeps this model and asks it nothing.
    personId: mention?.kind === "person" ? null : actor.id,
    privateTo: shared ? null : actor.id,
    isKept: false,
  });
  await database.queue.ready();
  return enter(database, { ...request, lock: "shared" }, async (entry) => {
    const { records } = entry;
    const { runs } = records;
    const current = await agentFor(entry, agentId);
    if (shared && current.kind !== "public") {
      throw new Problem("invalid");
    }
    const recipients = await addressed(records, agentId, shared, question, mention);
    // The model has to come from the version that the run gets.
    const isMoved = !model && current.number !== agent.number;
    if ("refusal" in found || isMoved) {
      if ((await runs.list(conversationId)).length === 0) {
        throw refuse("refusal" in found ? found.refusal : "changed_elsewhere");
      }
    } else {
      if (skills.length > 0 && (await runs.list(conversationId)).length === 0) {
        await checkStarted(records, skills, { id: agentId, kind: current.kind });
      }
      const sent = await filesToSend(records, actor.id, conversationId, files);
      const isAsked = await runs.ask(
        { userId: actor.id, version: current.number },
        { conversationId, runId: randomUUID() },
        {
          agent: { id: agentId, kind: current.kind },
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
    const conversation = await describe(runtime.tools, records, conversationId);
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
      conversation.agent.id !== agentId
    ) {
      throw new Problem("already_created");
    }
    return conversation;
  });
}

const isForPerson = (reason: PauseReason) =>
  typeof reason === "object" && reason.kind === "weekly_budget_used_up";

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
  const { threads, events } = records;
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
  if ("refusal" in found) {
    const { refusal } = found;
    // A paused thread goes on once when the budget of its person is what stops it now, or no longer.
    // The worker pauses it again for the current reason, which decides whether another model helps.
    if (
      reason === null ||
      typeof refusal === "string" ||
      isForPerson(refusal) === isForPerson(reason)
    ) {
      throw refuse(refusal);
    }
  }
  if (isKept) {
    return null;
  }
  const leaves = isOnDevice(current) && !isOnDevice(picked);
  const isWithdrawn =
    isOnDevice(current) &&
    "refusal" in
      (await openPlace(runtime, { records, workspace }, current, { ...whose, isKept: true }));
  const isBack = isNext && isOnDevice(picked) && (await events.hasLeftDevice(conversationId));
  const mayChange = leaves
    ? isNext && isWithdrawn
    : isWithdrawn || isBack || mayChangeModel(reason);
  if (current && !mayChange) {
    throw new Problem("changed_elsewhere");
  }
  if (!(await threads.pickModel(conversationId, picked))) {
    throw new Problem("model_removed");
  }
  return leaves ? (thread?.device ?? null) : null;
}

export type HeldRun = NonNullable<Awaited<ReturnType<WorkspaceRecords["runs"]["hold"]>>>;
/** Without a text they only continue a pause. */
type Words = Parameters<WorkspaceRecords["runs"]["continue"]>[1];

async function continuePaused(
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

export function readConversation(
  { database, tools }: Runtime,
  actor: Actor,
  { workspaceId, conversationId }: Target,
): Promise<Conversation> {
  return enter(database, { userId: actor.id, workspaceId, isSnapshot: true }, ({ records }) =>
    describe(tools, records, conversationId),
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
    const event = await records.events.find(conversationId, position);
    if (!event) {
      throw new Problem("not_found");
    }
    return { results: resultsIn(event) };
  });
}

export function stopTask(
  { database, tools }: Runtime,
  actor: Actor,
  { workspaceId, conversationId, taskId }: Target & { taskId: string },
) {
  return enter(database, { userId: actor.id, workspaceId, lock: true }, async ({ records }) => {
    if (!(await records.threads.thread(conversationId))) {
      throw new Problem("not_found");
    }
    const edge = await records.tasks.find(taskId);
    if (edge?.callerConversationId === conversationId && edge.conversationId && !edge.endedAt) {
      await stopTree(records, edge.conversationId);
    }
    return describe(tools, records, conversationId);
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
    const { runs, events, tasks } = records;
    if (!(await records.threads.thread(conversationId))) {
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
        if ((await events.latest(id))?.run.status === "paused") {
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
    await records.turns.holdTree(conversationId);
    // An agent that writes into another thread holds two as well, in the same order. All locks on runs
    // come first, because whoever continues one also wakes the threads above it.
    const held = [];
    for (const id of paused.toSorted()) {
      const run = await records.asThreadReader(id, () => runs.hold(id));
      // A plan or key goes on only from its own thread, which says what another try may cost.
      if (run?.status === "paused" && !isPlanPause(run.reason)) {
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
      await records.asThreadReader(id, async () => {
        try {
          await continuePaused(runtime, entry, id, run, words);
        } catch (error) {
          const thread = isProblem(error) && (await records.threads.thread(id));
          // A thread that paused for another reason keeps its model, so nobody can pick one there.
          const { model = null } = thread || {};
          if (!thread || (model && !isOnDevice(model) && !mayChangeModel(run.reason))) {
            throw error;
          }
          const blocked = { conversationId: id, agent: thread.agent.name };
          throw new Problem(error.code, { provider: error.provider, blocked });
        }
      });
    }
    return describe(runtime.tools, records, conversationId);
  });
}

/** The message of `continueOnCompany` in the shared endpoints says what this does. */
export async function continueOnCompany(
  runtime: Runtime,
  actor: Actor,
  { workspaceId, conversationId }: Target,
  { id, runId, claim, model }: CompanyInput,
): Promise<Conversation> {
  const { database } = runtime;
  const request = { userId: actor.id, workspaceId };
  await database.queue.ready();
  return enter(database, { ...request, lock: "shared" }, async (entry) => {
    const { records } = entry;
    const { runs, threads, events } = records;
    const run = await runs.hold(conversationId);
    const thread = await threads.thread(conversationId);
    if (!run || thread?.privateTo !== actor.id) {
      throw new Problem("not_found");
    }
    const content = { id, by: actor.id, from: { runId, claim }, picked: model };
    const said = await events.said(conversationId, id);
    if (said) {
      if (
        said.kind !== "company" ||
        !isDeepStrictEqual({ ...said.content, ...content }, said.content)
      ) {
        throw new Problem("already_created");
      }
      return describe(runtime.tools, records, conversationId);
    }
    if (
      run.id !== runId ||
      run.claim !== claim ||
      !(run.waitsForDevice || run.status === "paused") ||
      !isOnDevice(thread.model) ||
      thread.device === null
    ) {
      throw new Problem("changed_elsewhere");
    }
    const { forId, requestId, agentVersion: version } = run;
    const { privateTo, device } = thread;
    const found = await openPlace(runtime, entry, model, {
      personId: forId,
      privateTo,
      isKept: false,
    });
    if ("refusal" in found) {
      throw refuse(found.refusal);
    }
    await leaveDevice(records, { conversationId, runId });
    await runs.retire(runId);
    if (!(await threads.pickModel(conversationId, model))) {
      throw new Problem("model_removed");
    }
    const edge = await records.tasks.of(conversationId);
    const group = edge && !edge.endedAt ? requestId : undefined;
    const next = randomUUID();
    await transition(records, conversationId, () =>
      runs.start(
        { userId: forId, version },
        { conversationId, runId: next },
        { kind: "company", content: { ...content, device } },
        {
          requestId: group ?? next,
          handOffs: 0,
          goesOnFrom: runId,
          ...(group && { group }),
        },
      ),
    );
    return describe(runtime.tools, records, conversationId);
  });
}

export function stopRun(
  { database, tools }: Runtime,
  actor: Actor,
  { workspaceId, conversationId }: Target,
  { runId }: StopInput,
): Promise<Conversation> {
  return enter(database, { userId: actor.id, workspaceId, lock: true }, async ({ records }) => {
    await stopTree(records, conversationId, runId);
    return describe(tools, records, conversationId);
  });
}

/**
 * Every look checks access again, so the stream ends for someone who lost a role or left, and for
 * nobody else. While nothing works, because the thread is quiet or waits for a person or a device, a
 * look reads its last position and status only.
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
      const latest = await records.events.latest(target.conversationId);
      if (!latest) {
        throw new Problem("not_found");
      }
      if (
        quiet &&
        latest.position === position &&
        latest.run.status === quiet.run.status &&
        latest.run.waitsForDevice === quiet.run.waitsForDevice &&
        (await records.lookBacks.isLookBackPending(target.conversationId)) === quiet.isLookingBack
      ) {
        return null;
      }
      const news = await describe(runtime.tools, records, target.conversationId, position);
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
      const active =
        (isUnderWay(run.status) && !run.waitsForDevice) || conversation.tasks.some((it) => it.open);
      quiet = active ? null : conversation;
    } else {
      yield null;
    }
    await sleep(quiet ? IDLE_POLL_MS : POLL_MS, undefined, { signal }).catch(() => undefined);
  }
}
