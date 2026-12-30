import { randomUUID } from "node:crypto";
import { nextTime, whens } from "@company/shared";
import type { Routine, RoutineChange, RoutineStart, RoutineSummary } from "@company/shared";
import { LAST_LENGTH, stateAfter } from "../domain/routine.ts";
import type { LastRun } from "../domain/routine.ts";
import { replyOf } from "../domain/run.ts";
import { modelColumns, pickedModel } from "../repositories/picked-model.ts";
import { OPEN } from "../repositories/run-records.ts";
import type { RoutineRow } from "../repositories/routine-records.ts";
import type { WorkspaceRecords } from "../repositories/workspace-records.ts";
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
  nextAt: row.nextAt?.toISOString() ?? null,
});

export async function describeRoutine(
  { routines }: WorkspaceRecords,
  row: RoutineRow,
): Promise<Routine> {
  return {
    ...summaryOf(row),
    instruction: row.instruction,
    agentId: row.agentId,
    runs: (await routines.runs(row.id, RUNS_SHOWN)).map(({ latestId: _, dueAt, ...run }) => ({
      ...run,
      dueAt: dueAt.toISOString(),
    })),
  };
}

/**
 * The newest run whose thread everyone can open who will see the next one. Whoever starts that can
 * often open more, such as their own runs from before the routine was for everyone.
 */
async function lastOf({ routines, runs, tasks }: WorkspaceRecords, { id, privateTo }: RoutineRow) {
  const [last] = await routines.runs(id, 1, { privateTo });
  if (!last) {
    return undefined;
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

/**
 * Opens the thread of a run and lets its agent begin. Needs the lock on the routine, so that a time
 * gets one run. The thread is an ordinary one from here on. When whoever asked for a shared routine can
 * no longer use its agent, it works for whom the thread falls to.
 */
export async function beginRun(
  records: WorkspaceRecords,
  routine: RoutineRow,
  { id, dueAt, startedBy }: { id: string; dueAt: Date; startedBy: RoutineStart },
) {
  const { agents, routines, runs, threads } = records;
  const [agent] = await agents.usable(routine.agentId);
  const [first] = whens.parse(routine.when);
  if (!agent || !first) {
    throw new Problem("not_found");
  }
  const last = (await lastOf(records, routine)) ?? null;
  const conversationId = randomUUID();
  // The model of its agent, never that of a device. Without one the worker pauses the run and says so.
  const model = pickedModel(agent);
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
          last,
        },
      },
      { requestId: id, routineId: routine.id, handOffs: 0, isUnwatched: startedBy === "time" },
    );
  });
}

/** Runs it now and leaves its times as they are. Needs the lock on the routine. */
export async function beginByHand(records: WorkspaceRecords, routine: RoutineRow, runId: string) {
  if ((await records.routines.workingIn(routine.id)).length > 0) {
    throw new Problem("already_running");
  }
  await beginRun(records, routine, { id: runId, dueAt: new Date(), startedBy: "hand" });
}

/** Needs the lock on the routine. */
export async function moveOn(
  { routines }: WorkspaceRecords,
  routine: RoutineRow,
  change: RoutineChange,
): Promise<RoutineRow> {
  const state = stateAfter(routine.state, change);
  if (state === routine.state) {
    return routine;
  }
  const nextAt = state === "on" ? nextTime(whens.parse(routine.when), new Date()) : null;
  await routines.change(routine.id, { state, nextAt });
  return { ...routine, state, nextAt };
}

/**
 * Ends every run that works, also one that whoever does this cannot open. Needs the workspace alone,
 * and that they can see the routine. `except` is their thread, which goes on.
 */
export async function stopRuns(records: WorkspaceRecords, routineId: string, except?: string) {
  for (const conversationId of await records.routines.workingIn(routineId)) {
    if (conversationId === except) {
      continue;
    }
    await records.asThreadReader(conversationId, async () => {
      const latest = await records.runs.hold(conversationId);
      // Work that a person began there since is theirs.
      if (latest && (latest.routineId === routineId || !OPEN.includes(latest.status))) {
        await stopTree(records, conversationId, latest.id);
      }
    });
  }
}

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
  return enter(database, { userId: actor.id, workspaceId, lock: "shared" }, async ({ records }) => {
    const routine = await lockExisting(records, routineId);
    if (!(await records.routines.hasRun(routineId, runId))) {
      await beginByHand(records, routine, runId);
    }
    return describeRoutine(records, routine);
  });
}

/** Takes the workspace alone, because a run that works ends with it. Doing it twice changes nothing. */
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
