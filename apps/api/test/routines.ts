import { randomUUID } from "node:crypto";
import { endpoints, nextTime } from "@company/shared";
import type { RoutineChange, RoutineRunState, When } from "@company/shared";
import { afterAll, expect, vi } from "vite-plus/test";
import { lookAtClock } from "../src/services/routine-clock.ts";
import { createRuntime } from "../src/services/runtime.ts";
import {
  found,
  join,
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
export const FRIDAY: Extract<When, { on: "time" }> = {
  on: "time",
  days: { week: ["friday"] },
  times: { at: ["16:00"] },
  timeZone: "Europe/Vienna",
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
  who.ask(endpoints.routine, { workspaceId, routineId: id }, null);

export const changeTo = (
  who: Person,
  { workspaceId }: { workspaceId: string },
  id: string,
  change: RoutineChange,
) => who.ask(endpoints.changeRoutine, { workspaceId, routineId: id }, { change });

/** Makes it due since a minute. Returns that time. Tests at once do not disturb each other so. */
export async function makeDue(routineId: string, at = new Date(Date.now() - 60_000)) {
  const { count } = await unrestricted((tx) =>
    tx.routine.updateMany({ where: { id: routineId, state: "on" }, data: { nextAt: at } }),
  );
  expect(count).toBe(1);
  return at.toISOString();
}

/** The clock goes forward for one that runs once: its time was a minute ago. */
export async function bringForward(routineId: string) {
  const when = onceIn(-1);
  const at = nextTime([when], new Date(0)) ?? new Date(0);
  await unrestricted((tx) =>
    tx.routine.updateMany({ where: { id: routineId }, data: { when: [when], nextAt: at } }),
  );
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
      if (!run) {
        throw new Error("No run");
      }
      return { ...run, workspaceId: at.workspaceId };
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
