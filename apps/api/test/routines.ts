import { randomUUID } from "node:crypto";
import { endpoints } from "@company/shared";
import type { RoutineRunState, When } from "@company/shared";
import { afterAll, expect, vi } from "vite-plus/test";
import { lookAtClock } from "../src/services/routine-clock.ts";
import { createRuntime } from "../src/services/runtime.ts";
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

// Set up by asking an agent, as a person does. The model does what the question tells it.

const runtime = createRuntime(options);
afterAll(() => Promise.all([runtime.database.close(), runtime.modelFetch.close()]));

export interface ToolCall {
  name: string;
  input: object;
}

/** What a run answers without using a tool. */
export const PLAIN = "Look at the projects.";
export const FRIDAY: When = {
  on: "time",
  days: { week: ["friday"] },
  times: { at: ["16:00"] },
  timeZone: "Europe/Vienna",
};
const DATES = Array.from({ length: 31 }, (_, index) => index + 1);
/** Every day at this time, such as 08:30. */
export const daily = (time: string): When => ({
  ...FRIDAY,
  days: { month: DATES },
  times: { at: [time] },
  timeZone: "UTC",
});
/** An instruction whose run makes these calls. */
export const doing = (...calls: Array<ToolCall>) => `Do it.\nCalls: ${JSON.stringify(calls)}`;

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
    await mira.ask(endpoints.createAgent, { workspaceId, agentId }, input);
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
  await who.ask(endpoints.ask, target, { files: [], skills: [], agentId, shared, question });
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
  input: { name?: string; instruction?: string; when?: Array<When>; who?: string } = {},
) {
  const call = save({ name: "Weekly summary", instruction: PLAIN, when: [FRIDAY], ...input });
  const [change] = await tell(who, at, [call]);
  if (!change?.routine) {
    throw new Error("The routine was not saved: " + JSON.stringify(change));
  }
  return change.routine.id;
}

export const routineOf = (who: Person, { workspaceId }: { workspaceId: string }, id: string) =>
  who.ask(endpoints.routine, { workspaceId, routineId: id }, null);

export const changeTo = (
  who: Person,
  { workspaceId }: { workspaceId: string },
  id: string,
  change: "pause" | "resume",
) => who.ask(endpoints.changeRoutine, { workspaceId, routineId: id }, { change });

/** Makes it due since a minute. Returns that time. Tests at once do not disturb each other so. */
export async function makeDue(routineId: string, at = new Date(Date.now() - 60_000)) {
  const { count } = await unrestricted((tx) =>
    tx.routine.updateMany({ where: { id: routineId, state: "on" }, data: { nextAt: at } }),
  );
  expect(count).toBe(1);
  return at.toISOString();
}

export const look = (at = new Date()) => lookAtClock(runtime.database, at);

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
  who.ask(endpoints.startRoutine, { workspaceId, routineId }, { runId: randomUUID() });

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
export async function connectMail(who: Person, { workspaceId, agentId }: Place) {
  const serverId = randomUUID();
  const key = `company-${serverId}`;
  const server = { workspaceId, serverId };
  await who.ask(endpoints.addServer, server, {
    name: "Mail",
    address: `${modelServer.origin}/mail`,
    agentId: null,
    headers: {},
  });
  await who.ask(endpoints.connectAccount, server, {
    owner: { kind: "workspace" },
    returnTo: `/w/${workspaceId}/connections/mcp-servers`,
    revision: null,
    label: "Company mail",
    requestId: randomUUID(),
    method: { kind: "key", key },
  });
  const place = { workspaceId, agentId };
  const [saved] = await who.ask(endpoints.agentServers, place, null);
  const tools = (saved?.accounts[0]?.tools ?? []).map((tool) => ({ ...tool, serverId }));
  const { newest } = await who.ask(endpoints.agent, place, null);
  await who.ask(endpoints.setAgentTools, place, { base: newest.number, tools });
  return {
    server,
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
