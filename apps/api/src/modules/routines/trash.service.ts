import type { Routine, TrashedRoutine } from "@company/shared";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { enter } from "../../database/gate.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { daysLeft } from "../workspaces/trash.rules.ts";
import { describeRoutine } from "./overview.service.ts";
import type { RoutineRow } from "./routines.repository.ts";
import { moveOn, stopRuns } from "./routines.service.ts";

interface Target {
  workspaceId: string;
  routineId: string;
}

/**
 * Ends its runs and moves it to Trash. One that is on is paused first, so it never comes back on while
 * nobody looks. Needs the workspace alone and the lock on the routine. `except` is as for `stopRuns`.
 */
export async function moveToTrash(
  records: WorkspaceRecords,
  routine: RoutineRow,
  { personId, except }: { personId: string; except?: string },
) {
  await stopRuns(records, routine, except);
  if (routine.state === "on") {
    await moveOn(records, routine, "pause", personId);
  }
  await records.watches.forget(routine.id);
  await records.routines.setTrashedAt(routine.id, new Date());
}

/** Doing it twice changes nothing, so the 30 days do not begin again. */
export function trashRoutine(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, routineId }: Target,
): Promise<null> {
  return enter(database, { userId: actor.id, workspaceId, lock: true }, async ({ records }) => {
    const routine = await records.routines.lock(routineId);
    if (routine) {
      await moveToTrash(records, routine, { personId: actor.id });
    }
    return null;
  });
}

/** One that is back already stays as it is, also when someone resumed it since. */
export function restoreRoutine(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, routineId }: Target,
): Promise<Routine> {
  return enter(database, { userId: actor.id, workspaceId, lock: "shared" }, async ({ records }) => {
    await records.routines.setTrashedAt(routineId, null);
    return describeRoutine(records, actor.id, routineId);
  });
}

export function listTrashedRoutines(
  { database }: Runtime,
  actor: Actor,
  { workspaceId }: { workspaceId: string },
): Promise<Array<TrashedRoutine>> {
  return enter(database, { userId: actor.id, workspaceId }, async ({ records }) =>
    (await records.routines.trashed()).map(({ trashedAt, ...routine }) => ({
      ...routine,
      daysLeft: daysLeft(trashedAt),
    })),
  );
}
