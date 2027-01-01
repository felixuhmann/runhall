import type { WorkspaceRecords } from "../../database/records.ts";
import { OPEN } from "../runs/runs.rules.ts";
import type { RoutineRow } from "./routines.repository.ts";

type Latest = NonNullable<Awaited<ReturnType<WorkspaceRecords["runs"]["newest"]>>>;

export interface Place {
  /** Whether other work goes on or is paused there. A run begins only after that, so it never mixes with it. */
  isBusy: boolean;
  /** The last run of the routine itself, when it failed there or waits for a computer. */
  left: Latest | null;
}

/**
 * Whether this start of the routine is still its own. Once a person continued it in the thread where the
 * routine answers, it is other work there, whether it is paused, waits for a computer or works.
 */
export const isItsOwn = async (
  { events }: WorkspaceRecords,
  { answersIn }: Pick<RoutineRow, "answersIn">,
  start: { id: string; conversationId: string },
) =>
  start.conversationId !== answersIn || !(await events.isContinued(start.conversationId, start.id));

/**
 * Whether one of its open runs works, so that no other begins by time or by hand. Those that stand aside
 * count only with `withAside`.
 */
export async function isAtWork(
  records: WorkspaceRecords,
  routine: RoutineRow,
  open: Awaited<ReturnType<WorkspaceRecords["routines"]["open"]>>,
  { withAside = false } = {},
) {
  for (const run of open) {
    if (run.isWorking && (withAside || !run.isAside) && (await isItsOwn(records, routine, run))) {
      return true;
    }
  }
  return false;
}

/** How a routine stands in the thread where it answers, if it has one, by the latest run there. */
async function placeOf(
  records: WorkspaceRecords,
  { id, answersIn }: Pick<RoutineRow, "id" | "answersIn">,
  latest: Latest | undefined,
): Promise<Place> {
  if (!answersIn || !latest || !OPEN.includes(latest.status)) {
    return { isBusy: false, left: null };
  }
  const isStuck = latest.status === "paused" || latest.waitsForDevice;
  // Not once a person gave it other work.
  const isLeft =
    isStuck &&
    latest.routineRunId !== null &&
    (await records.runs.workOf(latest.id)).routineId === id &&
    (await isItsOwn(
      records,
      { answersIn },
      { id: latest.routineRunId, conversationId: answersIn },
    ));
  return { isBusy: !isLeft, left: isLeft ? latest : null };
}

/** The same for whoever begins a run. It takes the thread, so that it stays so. */
export async function holdPlace(records: WorkspaceRecords, routine: RoutineRow): Promise<Place> {
  const { answersIn } = routine;
  if (!answersIn) {
    return placeOf(records, routine, undefined);
  }
  await records.turns.holdTree(answersIn);
  return placeOf(records, routine, await records.runs.hold(answersIn));
}

/** The same without taking the thread, so it can be otherwise a moment later. */
export const placeNow = async (
  records: WorkspaceRecords,
  routine: Pick<RoutineRow, "id" | "answersIn">,
) =>
  placeOf(
    records,
    routine,
    routine.answersIn ? await records.runs.newest(routine.answersIn) : undefined,
  );

/**
 * Whether nothing new could begin a run in the thread where the routine answers. What failed there makes
 * room.
 */
export const isTaken = ({ isBusy, left }: Place) => isBusy || left?.waitsForDevice === true;

/** Whether a person wrote, answered a question or continued work in this thread or in one of the tasks below it. */
async function hasPerson(records: WorkspaceRecords, conversationId: string): Promise<boolean> {
  const threads = [conversationId];
  for (const id of threads) {
    const isTheirs = await records.asThreadReader(id, async () => {
      const below = await records.tasks.from(id);
      threads.push(...below.flatMap((task) => task.conversationId ?? []));
      return records.events.hasPerson(id);
    });
    if (isTheirs) {
      return true;
    }
  }
  return false;
}

/**
 * Whether what a run left in this thread stays when the next one begins. When a person wrote or
 * continued work there or in one of its tasks, it is theirs with everything in it: it is in their list,
 * and they can stop it there. The thread in which a routine answers was theirs before.
 */
export const isKept = async (
  records: WorkspaceRecords,
  { answersIn }: Pick<RoutineRow, "answersIn">,
  conversationId: string,
) => conversationId === answersIn || (await hasPerson(records, conversationId));
