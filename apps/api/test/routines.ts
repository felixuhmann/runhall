import { randomUUID } from "node:crypto";
import type { Transaction } from "@company/db";
import { api, nextTime } from "@company/shared";
import type { RoutineChange, RoutineRunState, ToolOwner, When } from "@company/shared";
import { afterAll, expect, vi } from "vite-plus/test";
import { createRuntime } from "../src/app/create-runtime.ts";
import { lookAtClock } from "../src/modules/routines/clock.service.ts";
import {
  found,
  join,
  modelServer,
  options,
  person,
  pickModel,
  read,
  unrestricted,
  untilRun,
} from "./harness.ts";
import type { Person, Target } from "./harness.ts";
import type { Mailbox } from "./mcp-server.ts";

// Set up by asking an agent, as a person does. The model does what the question tells it.

const runtime = createRuntime(options);
afterAll(() => Promise.all([runtime.database.close(), runtime.modelFetch.close()]));

export interface ToolCall {
  name: string;
  input: object;
}

/** What a run answers without using a tool. */
export const PLAIN = "Look at the projects.";
export const FRIDAY: Extract<When, { on: "time" }> = {
  on: "time",
  days: { week: ["friday"] },
  times: { at: ["16:00"] },
  timeZone: "Europe/Vienna",
};
const WEEK = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
] as const;
/**
 * Once a week, and the last time and the next one are days away. So a test can set its next time back by
 * hours, and no real time of it came since then.
 */
export const WEEKLY: Extract<When, { on: "time" }> = {
  ...FRIDAY,
  days: { week: WEEK.filter((_, day) => day === (new Date().getUTCDay() + 3) % 7) },
};
/** What clocks in Vienna show at a moment. */
export const inVienna = (at: Date) =>
  at.toLocaleString("sv", { timeZone: "Europe/Vienna" }).slice(0, 16).replace(" ", "T");
/** Once, this many minutes from now. */
export const onceIn = (minutes: number): When => ({
  on: "once",
  at: inVienna(new Date(Date.now() + minutes * 60_000)),
  timeZone: "Europe/Vienna",
});
const DATES = Array.from({ length: 31 }, (_, index) => index + 1);
/** Every day at this time, such as 08:30. */
export const daily = (time: string): Extract<When, { on: "time" }> => ({
  ...FRIDAY,
  days: { month: DATES },
  times: { at: [time] },
  timeZone: "UTC",
});
/** An instruction whose run makes these calls. */
export const doing = (...calls: Array<ToolCall>) => `Do it.\nCalls: ${JSON.stringify(calls)}`;

export const HOUR_MS = 60 * 60_000;
export const hoursAgo = (hours: number) => new Date(Date.now() - hours * HOUR_MS);
/** The minutes of a time that comes every day, without its seconds. */
export const clockOf = (at: Date) => at.toISOString().slice(11, 16);
export const question = {
  name: "ask_person",
  input: { questions: [{ question: "Which month?", choices: [] }] },
};
export const page = (title: string) => ({
  name: "write_page",
  input: { title, body: "Quarterly summary.", readers: "everyone" },
});

/** Mira owns the workspace and Jay is in it. Both can use the public agent. */
export async function office() {
  const [mira, jay] = await Promise.all([person("Mira Berg"), person("Jay")]);
  const workspaceId = await found(mira);
  await join(mira, workspaceId, jay);
  const model = await pickModel(mira, workspaceId, "teammate");
  const hire = async (name: string, kind: "public" | "private" = "public") => {
    const agentId = randomUUID();
    const access = kind === "public" ? { kind, reads: [], edits: [] } : { kind };
    const input = { skillIds: [], name, face: "🛟", instructions: "Help.", model, access };
    await mira.ask(api.agents.create, { workspaceId, agentId }, input);
    return agentId;
  };
  const agentId = await hire("Cleo");
  return {
    mira,
    jay,
    workspaceId,
    model,
    agentId,
    hire,
    agentOf: () => ({ workspaceId, agentId }),
  };
}
export type Office = Awaited<ReturnType<typeof office>>;
type Place = Pick<Office, "workspaceId" | "agentId">;

/** Asks the agent to make these calls in a new thread. */
export async function ask(
  who: Person,
  { workspaceId, agentId }: Place,
  calls: Array<ToolCall>,
  { shared = false, words = "Please." } = {},
): Promise<Target> {
  const target = { workspaceId, conversationId: randomUUID() };
  const question = `${words}\nCalls: ${JSON.stringify(calls)}`;
  await who.ask(api.conversations.ask, target, {
    files: [],
    skills: [],
    agentId,
    shared,
    question,
  });
  return target;
}

/** What the lines of a thread say that its agent did with routines, and what it was refused. */
export const told = async (who: Person, target: Target) =>
  (await read(who, target)).events.flatMap((event) =>
    event.kind === "result" && event.change?.kind === "routine" ? [event.change] : [],
  );

export async function tell(
  who: Person,
  at: Place,
  calls: Array<ToolCall>,
  setting?: Parameters<typeof ask>[3],
) {
  const target = await ask(who, at, calls, setting);
  await untilRun(who, target, "complete");
  return told(who, target);
}

export const save = (input: object): ToolCall => ({ name: "save_routine", input });
export const control = (routineId: string, action: string): ToolCall => ({
  name: "control_routine",
  input: { routineId, action },
});

/** Adds one and returns its ID. */
export async function addRoutine(
  who: Person,
  at: Place,
  /** The starts are as an agent writes them. */
  input: { name?: string; instruction?: string; when?: Array<object>; who?: string } = {},
) {
  const call = save({ name: "Weekly summary", instruction: PLAIN, when: [WEEKLY], ...input });
  const [change] = await tell(who, at, [call]);
  if (!change?.routine) {
    throw new Error("The routine was not saved: " + JSON.stringify(change));
  }
  return change.routine.id;
}

/** A start by an event as an agent writes it. */
export const on = (event: string, only?: object) => ({ on: "event", event, ...(only && { only }) });
/** Adds one with starts as an agent writes them. */
export async function addFor(
  who: Person,
  at: Office,
  when: Array<object>,
  { instruction = PLAIN, runs }: { instruction?: string; runs?: number } = {},
) {
  const [change] = await tell(who, at, [
    save({ name: "After it", instruction, when, runs, answersIn: "new_threads" }),
  ]);
  if (!change?.routine) {
    throw new Error("The routine was not saved: " + JSON.stringify(change));
  }
  return change.routine.id;
}

/**
 * Asks in a thread to come back to it, once in an hour when nothing else is said. Returns the routine
 * and the thread.
 */
export async function askToComeBack(
  who: Person,
  at: Place,
  input: { instruction?: string; when?: Array<When>; runs?: number; answersIn?: string } = {},
  setting?: Parameters<typeof ask>[3],
) {
  const call = save({ name: "Look again", instruction: PLAIN, when: [onceIn(60)], ...input });
  const target = await ask(who, at, [call], setting);
  await untilRun(who, target, "complete");
  const [change] = await told(who, target);
  if (!change?.routine) {
    throw new Error("The routine was not saved: " + JSON.stringify(change));
  }
  return { id: change.routine.id, target };
}

export const routineOf = (who: Person, { workspaceId }: { workspaceId: string }, id: string) =>
  who.ask(api.routines.read, { workspaceId, routineId: id }, null);

export const changeTo = (
  who: Person,
  { workspaceId }: { workspaceId: string },
  id: string,
  change: RoutineChange,
) => who.ask(api.routines.change, { workspaceId, routineId: id }, { change });

/** Makes it due since a minute. Returns that time. Tests at once do not disturb each other so. */
export async function makeDue(routineId: string, at = new Date(Date.now() - 60_000)) {
  const { count } = await unrestricted((tx) =>
    tx.routine.updateMany({ where: { id: routineId, state: "on" }, data: { nextAt: at } }),
  );
  expect(count).toBe(1);
  return at.toISOString();
}

/** The clock goes forward, and the only time of this one was so many minutes ago. */
export async function bringForward(routineId: string, minutes = 1) {
  const when = onceIn(-minutes);
  const at = nextTime([when], new Date(0)) ?? new Date(0);
  await unrestricted((tx) =>
    tx.routine.updateMany({ where: { id: routineId }, data: { when: [when], nextAt: at } }),
  );
  return at.toISOString();
}

export async function look(at = new Date()) {
  while (await lookAtClock(runtime.database, at)) {
    // It said that there is more to do at once.
  }
}

let looking: Promise<void> | undefined;
/** A worker has looked at all that happened here, so what has not started by now never will. */
export const allLookedAt = ({ workspaceId }: { workspaceId: string }) =>
  vi.waitFor(
    async () => {
      // A look is for all workspaces, so tests side by side share it.
      looking ??= look().finally(() => {
        looking = undefined;
      });
      await looking;
      const left = await unrestricted((tx) => tx.happening.count({ where: { workspaceId } }));
      expect(left).toBe(0);
    },
    { timeout: 40_000, interval: 100 },
  );

/** Jay added a contact at this moment, and no worker has looked at it yet. */
export async function noteContact(
  tx: Transaction,
  { workspaceId, jay }: Pick<Office, "workspaceId" | "jay">,
  createdAt: Date,
) {
  const contactId = randomUUID();
  await tx.contact.createMany({
    data: { workspaceId, id: contactId, name: "Ren", doNotContact: false },
  });
  await tx.workEvent.createMany({
    data: { workspaceId, contactId, actorId: jay.id, kind: "created", detail: {}, createdAt },
  });
}

/** The starts that are saved for this routine, the oldest first. */
export const saved = (routineId: string) =>
  unrestricted((tx) =>
    tx.routineRun.findMany({ where: { routineId }, orderBy: [{ dueAt: "asc" }, { id: "asc" }] }),
  );
/** The same, once a worker has looked at all that happened. */
export async function starts(at: { workspaceId: string }, routineId: string) {
  await allLookedAt(at);
  return saved(routineId);
}

/** Its time comes. Any worker can be the one that takes it, so this waits until it has moved on. */
export async function comeDue(routineId: string, time?: Date) {
  const at = await makeDue(routineId, time);
  await look();
  await vi.waitFor(
    async () => {
      const row = await unrestricted((tx) => tx.routine.findFirst({ where: { id: routineId } }));
      expect(row?.nextAt?.toISOString()).not.toBe(at);
    },
    { timeout: 20_000, interval: 50 },
  );
  return at;
}

/** Its newest run, once it is in this state. Only for one that has a thread. */
export const untilLast = (
  who: Person,
  at: { workspaceId: string },
  id: string,
  state: RoutineRunState,
) =>
  vi.waitFor(
    async () => {
      const { runs } = await routineOf(who, at, id);
      expect(runs[0]?.state).toBe(state);
      const [run] = runs;
      if (!run?.conversationId) {
        throw new Error("No run with a thread");
      }
      return { ...run, conversationId: run.conversationId, workspaceId: at.workspaceId };
    },
    { timeout: 40_000, interval: 100 },
  );

export const runNow = (who: Person, { workspaceId }: { workspaceId: string }, routineId: string) =>
  who.ask(api.routines.start, { workspaceId, routineId }, { runId: randomUUID() });

/** How many runs it had, whoever sees them. */
export const runsOf = (routineId: string) =>
  unrestricted((tx) => tx.routineRun.count({ where: { routineId } }));

/** The newest at the beginning. */
export const untilRuns = (
  who: Person,
  at: { workspaceId: string },
  id: string,
  states: Array<RoutineRunState>,
) =>
  vi.waitFor(
    async () => {
      expect((await routineOf(who, at, id)).runs.map(({ state }) => state)).toEqual(states);
    },
    { timeout: 40_000, interval: 100 },
  );

/**
 * Connects the mail server of the tests to this agent, with an account for the whole company. `sent`
 * lists what arrived there from this account.
 */
export async function connectMail(
  who: Person,
  { workspaceId, agentId }: Place,
  owner: ToolOwner = { kind: "workspace" },
) {
  const serverId = randomUUID();
  const key = `company-${serverId}`;
  const server = { workspaceId, serverId };
  await who.ask(api.toolServers.add, server, {
    name: "Mail",
    address: `${modelServer.origin}/mail`,
    agentId: null,
    headers: {},
  });
  await who.ask(api.toolServers.connect, server, {
    owner,
    returnTo: `/w/${workspaceId}/connections/mcp-servers`,
    revision: null,
    label: "Company mail",
    requestId: randomUUID(),
    method: { kind: "key", key },
  });
  const place = { workspaceId, agentId };
  const [saved] = await who.ask(api.toolServers.listOfAgent, place, null);
  const tools = (saved?.accounts[0]?.tools ?? []).map((tool) => ({ ...tool, serverId }));
  const { newest } = await who.ask(api.agents.read, place, null);
  await who.ask(api.toolServers.setToolsOfAgent, place, { base: newest.number, tools });
  return {
    server,
    /** What this account finds there from now on. */
    fill: (...messages: Mailbox["messages"]) => {
      const mailbox: Mailbox = {
        messages,
        keepsSent: false,
        afterSending: null,
        answer: "ok",
        before: null,
      };
      modelServer.mail.mailboxes.set(key, mailbox);
      return mailbox;
    },
    sent: () => modelServer.mail.calls.filter(({ account }) => account === key).length,
  };
}

/** Adds one whose runs send an email. The thread that adds it would send one too, so it says so later. */
export async function addMailRoutine(
  who: Person,
  at: Place,
  input: Parameters<typeof addRoutine>[2] = {},
) {
  const id = await addRoutine(who, at, input);
  await unrestricted((tx) =>
    tx.routine.updateMany({ where: { id }, data: { instruction: "Use mail send." } }),
  );
  return id;
}

export const troubleOf = async (
  who: Person,
  { workspaceId }: Pick<Office, "workspaceId">,
  id: string,
) => {
  const { routines } = await who.ask(api.inbox.list, { workspaceId }, null);
  return routines.find(({ routine }) => routine.id === id)?.items ?? [];
};
/** What waits for this person in the inbox. */
export const waitingFor = async (who: Person, { workspaceId }: Pick<Office, "workspaceId">) =>
  (await who.ask(api.inbox.list, { workspaceId }, null)).waiting.map(({ card }) => card.id);
export const see = (who: Person, { workspaceId }: Pick<Office, "workspaceId">, routineId: string) =>
  who.ask(api.routines.markRead, { workspaceId, routineId }, { through: new Date().toISOString() });
export const remove = (
  who: Person,
  { workspaceId }: Pick<Office, "workspaceId">,
  routineId: string,
) => who.ask(api.routines.trash, { workspaceId, routineId }, null);
export async function cardOf(who: Person, target: Target) {
  const [card] = (await read(who, target)).requests;
  if (!card) {
    throw new Error("No card");
  }
  return card;
}
export const allow = (
  who: Person,
  { workspaceId }: Pick<Office, "workspaceId">,
  requestId: string,
  allowance: "once" | "always" | "routine" = "once",
) => who.ask(api.requests.decide, { workspaceId, requestId }, { decision: "allow", allowance });
export const askFirst = (at: Office, tool: string) =>
  at.mira.ask(api.agentTools.set, { ...at.agentOf(), tool }, { rule: "ask", base: "on" });

/** Takes the model of the agent away, so that each run fails before it asks one. */
export const loseModel = (at: Office) =>
  at.mira.ask(
    api.models.remove,
    { workspaceId: at.workspaceId, connectionId: at.model.connectionId },
    { name: at.model.model },
  );

/** What a tool answered the model, in the last thread that asked with these words. */
export async function heard(who: Person, at: Office, calls: Array<ToolCall>) {
  const words = `Show tools ${randomUUID()}.`;
  const target = await ask(who, at, calls, { words });
  await untilRun(who, target, "complete");
  const { events } = await read(who, target);
  const last = events.findLast((event) => event.kind === "step");
  return last?.kind === "step" ? last.text : "";
}
