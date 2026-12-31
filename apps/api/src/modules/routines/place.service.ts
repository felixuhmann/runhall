import { isUnderWay } from "@company/shared";
import type { WorkspaceRecords } from "../../database/records.ts";
import type { RoutineRow } from "./routines.repository.ts";

export type Open = Awaited<ReturnType<WorkspaceRecords["routines"]["open"]>>;
type Latest = NonNullable<Awaited<ReturnType<WorkspaceRecords["runs"]["hold"]>>>;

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
const isItsOwn = async (
  { runs }: WorkspaceRecords,
  { answersIn }: Pick<RoutineRow, "answersIn">,
  start: { id: string; conversationId: string },
) =>
  start.conversationId !== answersIn || !(await runs.isContinued(start.conversationId, start.id));

/** Whether one of its open runs works, so that no other begins. Those that events started never count. */
export async function isAtWork(records: WorkspaceRecords, routine: RoutineRow, open: Open) {
  for (const run of open) {
    if (run.isWorking && !run.isByEvent && (await isItsOwn(records, routine, run))) {
      return true;
    }
  }
  return false;
}

/** Takes the thread in which a routine answers, if it has one, and says how it stands there. */
export async function holdPlace(
  records: WorkspaceRecords,
  { id, answersIn }: RoutineRow,
): Promise<Place> {
  const { runs, turns } = records;
  if (!answersIn) {
    return { isBusy: false, left: null };
  }
  await turns.holdTree(answersIn);
  const latest = await runs.hold(answersIn);
  const isPaused = latest?.status === "paused";
  if (!latest || (!isPaused && !isUnderWay(latest.status))) {
    return { isBusy: false, left: null };
  }
  const isStuck = isPaused || latest.waitsForDevice;
  // Not once a person gave it other work.
  const isLeft =
    isStuck &&
    latest.routineRunId !== null &&
    (await runs.workOf(latest.id)).routineId === id &&
    (await isItsOwn(
      records,
      { answersIn },
      { id: latest.routineRunId, conversationId: answersIn },
    ));
  return { isBusy: !isLeft, left: isLeft ? latest : null };
}
