import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { chosenTools, nextTime, pauseReason, timeAfter, whens } from "@company/shared";
import type {
  ReadInput,
  Routine,
  RoutineChange,
  RoutineStart,
  RoutineSummary,
  When,
} from "@company/shared";
import { LAST_LENGTH, outcomeOf, stateAfter, unavailableTools } from "../domain/routine.ts";
import type { LastRun, RoutineStarted } from "../domain/routine.ts";
import { replyOf } from "../domain/run.ts";
import { deviceModelOf } from "../domain/turn.ts";
import { modelColumns, pickedModel } from "../repositories/picked-model.ts";
import type { RoutineRow } from "../repositories/routine-records.ts";
import type { WorkspaceRecords } from "../repositories/workspace-records.ts";
import { chosenWith } from "./connections.ts";
import { enter } from "./gate.ts";
import { Problem } from "./problem.ts";
import type { Actor, Runtime } from "./runtime.ts";
import { stopTree } from "./tasks.ts";

interface Target {
  workspaceId: string;
  routineId: string;
}

/** How many of its runs a routine shows. */
const RUNS_SHOWN = 5;

export const summaryOf = (row: RoutineRow): RoutineSummary => ({
  id: row.id,
  name: row.name,
  when: whens.parse(row.when),
  isShared: row.privateTo === null,
  state: row.state,
  pausedBecause: pauseReason.nullable().parse(row.pausedBecause),
  nextAt: row.nextAt?.toISOString() ?? null,
});

/** The newest first. */
export const runsOf = async (
  { routines }: WorkspaceRecords,
  routineId: string,
  limit: number,
): Promise<Routine["runs"]> =>
  (await routines.runs(routineId, limit)).map((run) => ({
    id: run.id,
    conversationId: run.conversationId,
    dueAt: run.dueAt.toISOString(),
    startedBy: run.startedBy,
    state: run.state,
    reason: pauseReason.nullable().parse(run.reason),
    computer: run.isAway || run.state === "missed" ? run.computer : null,
  }));

export async function describeRoutine(
  records: WorkspaceRecords,
  row: RoutineRow,
): Promise<Routine> {
  return {
    ...summaryOf(row),
    instruction: row.instruction,
    agentId: row.agentId,
    computer: row.harness === null ? null : { name: row.computer },
    runs: await runsOf(records, row.id, RUNS_SHOWN),
  };
}

/**
 * The newest run whose thread everyone can open who will see the next one. Whoever starts that can
 * often open more, such as their own runs from before the routine was for everyone.
 */
async function lastOf({ routines, runs, tasks }: WorkspaceRecords, { id, privateTo }: RoutineRow) {
  const last = await routines.lastSeenBy(id, privateTo);
  if (!last?.latestId || !last.conversationId) {
    return null;
  }
  const position = await tasks.lastReply(last.latestId);
  const event = position === null ? undefined : await runs.event(last.conversationId, position);
  const text =
    event?.kind === "step"
      ? replyOf(event.content.messages).text
      : event?.kind === "stopped"
        ? event.content.text
        : "";
  return {
    at: last.dueAt.toISOString(),
    state: last.state,
    text: text.slice(0, LAST_LENGTH).toWellFormed(),
    threadId: last.conversationId,
  } satisfies LastRun;
}

type UsableAgent = Awaited<ReturnType<WorkspaceRecords["agents"]["usable"]>>[number];

/**
 * The chosen tools that an agent cannot use now, for example because an account is signed out. The
 * inbox says it once, so the time stays until something else is missing.
 */
async function lookAtTools(records: WorkspaceRecords, routine: RoutineRow, agent: UsableAgent) {
  const chosen = chosenTools.parse(agent.tools);
  const { bindings } =
    chosen.length > 0 ? await chosenWith(records, agent, chosen) : { bindings: [] };
  const reasons = [...new Set(bindings.flatMap(({ reason }) => reason ?? []))].toSorted();
  const known = unavailableTools.nullable().parse(routine.unavailable);
  if (!isDeepStrictEqual(reasons, known?.reasons ?? [])) {
    await records.routines.change(routine.id, {
      unavailable: reasons.length > 0 ? { reasons, at: new Date().toISOString() } : null,
    });
  }
  return reasons;
}

/**
 * The model of its agent, or the one on the computer of its person. Null once either was removed, and
 * then the worker pauses the run and says so.
 */
const modelOf = ({ deviceId, harness, model }: RoutineRow, agent: UsableAgent) => {
  if (harness === null || model === null) {
    return pickedModel(agent);
  }
  return deviceId && deviceModelOf({ deviceId, harness, model });
};

/**
 * Opens the thread of a run and lets its agent begin. Needs the lock on the routine, so that a time
 * gets one run. The thread is an ordinary one from here on. When whoever asked for a shared routine can
 * no longer use its agent, it works for whom the thread falls to.
 */
export async function beginRun(
  records: WorkspaceRecords,
  routine: RoutineRow,
  {
    id,
    dueAt,
    startedBy,
    late,
  }: { id: string; dueAt: Date; startedBy: RoutineStart; late: RoutineStarted["late"] },
) {
  const { agents, routines, runs, threads } = records;
  const [agent] = await agents.usable(routine.agentId);
  const [first] = whens.parse(routine.when);
  if (!agent || !first) {
    throw new Problem("not_found");
  }
  const last = await lastOf(records, routine);
  const unavailable = await lookAtTools(records, routine, agent);
  const conversationId = randomUUID();
  const model = modelOf(routine, agent);
  await records.signingAs(agent.id, async () => {
    await runs.open({
      id: conversationId,
      privateTo: routine.privateTo,
      agentId: agent.id,
      agentKind: agent.kind,
      startedBy: agent.id,
      title: routine.name,
      isQuiet: true,
      ...(model && modelColumns(model)),
    });
    if (!routine.privateTo) {
      await threads.addOwner(conversationId, routine.ownerId);
    }
    const [userId = routine.ownerId] = await threads.owners(conversationId);
    await routines.addRun({ id, routineId: routine.id, conversationId, dueAt, startedBy });
    await runs.start(
      { userId, version: agent.number },
      { conversationId, runId: id },
      {
        kind: "routine",
        content: {
          routine: { id: routine.id, name: routine.name },
          text: routine.instruction,
          at: dueAt.toISOString(),
          timeZone: first.timeZone,
          startedBy,
          late,
          unavailable,
          last,
        },
      },
      { requestId: id, handOffs: 0, isUnwatched: startedBy === "time" },
    );
  });
}

/**
 * Runs it now and leaves its times as they are. Needs the workspace alone and the lock on the routine,
 * because it takes the place of a run that waits.
 */
export async function beginByHand(records: WorkspaceRecords, routine: RoutineRow, runId: string) {
  const open = await records.routines.open(routine.id);
  if (open.some(({ isWorking }) => isWorking)) {
    throw new Problem("already_running");
  }
  await endRuns(records, open);
  await beginRun(records, routine, {
    id: runId,
    dueAt: new Date(),
    startedBy: "hand",
    late: null,
  });
}

/**
 * When it runs next, after whatever changed it. Every next time comes from here, so that none is less
 * than 15 minutes after the last run by time, or a time again that came already. Needs the lock on it.
 */
export async function nextOf(
  { routines }: WorkspaceRecords,
  routineId: string,
  starts: Array<When>,
  now: Date,
): Promise<Date> {
  const { ran, came } = await routines.lastTimes(routineId);
  const after = came && came > now ? came : now;
  return ran ? timeAfter(starts, ran, after) : nextTime(starts, after);
}

/** Needs the lock on the routine. */
export async function moveOn(
  records: WorkspaceRecords,
  routine: RoutineRow,
  change: RoutineChange,
): Promise<RoutineRow> {
  const state = stateAfter(routine.state, change);
  if (state === routine.state) {
    return routine;
  }
  const now = new Date();
  const next = {
    state,
    stateAt: now,
    pausedBecause: null,
    nextAt:
      state === "on" ? await nextOf(records, routine.id, whens.parse(routine.when), now) : null,
  };
  await records.routines.change(routine.id, next);
  return { ...routine, ...next };
}

/** Whether a person wrote or answered a question in this thread or in one of the tasks below it. */
async function hasPerson(records: WorkspaceRecords, conversationId: string): Promise<boolean> {
  const threads = [conversationId];
  for (const id of threads) {
    const isTheirs = await records.asThreadReader(id, async () => {
      const below = await records.tasks.from(id);
      threads.push(...below.flatMap((task) => task.conversationId ?? []));
      return records.runs.hasPerson(id);
    });
    if (isTheirs) {
      return true;
    }
  }
  return false;
}

/**
 * Ends these runs, whether they work or wait. Their cards expire, so that nobody can begin the work
 * again. It includes runs that whoever does this cannot open. When a person wrote in the thread of a
 * run or in one of its tasks, it is theirs with everything in it: it is in their list, and they can
 * stop it there. Needs the workspace alone, and that they can see the routine.
 */
export async function endRuns(
  records: WorkspaceRecords,
  open: Array<{ id: string; conversationId: string }>,
) {
  for (const { id, conversationId } of open) {
    await records.asThreadReader(conversationId, async () => {
      const latest = await records.runs.hold(conversationId);
      const run = await records.routines.run(id);
      if (!latest || !run || (await hasPerson(records, conversationId))) {
        return;
      }
      // Before it ends, because its thread does not say afterwards what it waited for.
      const outcome = outcomeOf(run);
      await stopTree(records, conversationId, latest.id, "expired");
      if (outcome) {
        const endedAt = outcome.kind === "failed" ? run.at : new Date();
        await records.routines.end(id, outcome, endedAt);
      }
    });
  }
}

/** Ends all its runs. `except` is the thread of whoever does this, which goes on. */
export const stopRuns = async (records: WorkspaceRecords, routineId: string, except?: string) =>
  endRuns(
    records,
    (await records.routines.open(routineId)).filter(
      ({ conversationId }) => conversationId !== except,
    ),
  );

async function lockExisting({ routines }: WorkspaceRecords, routineId: string) {
  const routine = await routines.lock(routineId);
  if (!routine) {
    throw new Problem("not_found");
  }
  return routine;
}

export function listRoutines(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, agentId }: { workspaceId: string; agentId: string },
): Promise<Array<RoutineSummary>> {
  return enter(database, { userId: actor.id, workspaceId }, async ({ records }) =>
    (await records.routines.of(agentId)).map(summaryOf),
  );
}

export function readRoutine(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, routineId }: Target,
): Promise<Routine> {
  return enter(database, { userId: actor.id, workspaceId }, async ({ records }) => {
    const routine = await records.routines.find(routineId);
    if (!routine) {
      throw new Problem("not_found");
    }
    return describeRoutine(records, routine);
  });
}

export function changeRoutine(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, routineId }: Target,
  change: RoutineChange,
): Promise<Routine> {
  return enter(database, { userId: actor.id, workspaceId, lock: "shared" }, async ({ records }) =>
    describeRoutine(records, await moveOn(records, await lockExisting(records, routineId), change)),
  );
}

export async function startRoutine(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, routineId }: Target,
  runId: string,
): Promise<Routine> {
  await database.queue.ready();
  return enter(database, { userId: actor.id, workspaceId, lock: true }, async ({ records }) => {
    const routine = await lockExisting(records, routineId);
    if (!(await records.routines.hasRun(routineId, runId))) {
      await beginByHand(records, routine, runId);
    }
    return describeRoutine(records, routine);
  });
}

/** Takes the workspace alone, because its runs end with it. Doing it twice changes nothing. */
export function deleteRoutine(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, routineId }: Target,
): Promise<null> {
  return enter(database, { userId: actor.id, workspaceId, lock: true }, async ({ records }) => {
    if (await records.routines.lock(routineId)) {
      await stopRuns(records, routineId);
      await records.routines.remove(routineId);
    }
    return null;
  });
}

export function markRoutineRead(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, routineId }: Target,
  { through }: ReadInput,
): Promise<null> {
  return enter(database, { userId: actor.id, workspaceId }, async ({ records }) => {
    if (!(await records.routines.read(routineId, actor.id, through))) {
      throw new Problem("not_found");
    }
    return null;
  });
}
