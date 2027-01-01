import { happened, pauseReason, routinePause, whens } from "@company/shared";
import type {
  HistoryPlace,
  ListedRoutine,
  Routine,
  RoutineHistory,
  RoutineRun,
  RoutineSummary,
  RoutineTrouble,
} from "@company/shared";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { enter } from "../../database/gate.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { Problem } from "../../platform/problem.ts";
import { isAtWork, isKept, isTaken, placeNow } from "./place.service.ts";
import type { RoutineRow, RunRow, SeenRoutine } from "./routines.repository.ts";
import { areFailures, computerOf, isLate, troubleOf } from "./routines.rules.ts";
import { looksDue } from "./watches.rules.ts";

/** How many of its runs a routine shows without its history. */
export const RUNS_SHOWN = 5;
/** A page of its history. */
const HISTORY_LENGTH = 25;

const summaryOf = (row: RoutineRow): RoutineSummary => ({
  id: row.id,
  name: row.name,
  when: whens.parse(row.when),
  isShared: row.privateTo === null,
  runsLeft: row.runsLeft,
  answersIn: row.answersIn,
  state: row.state,
  pausedBecause: routinePause.nullable().parse(row.pausedBecause),
  nextAt: row.nextAt?.toISOString() ?? null,
});

const toRun = (run: RunRow): RoutineRun => ({
  id: run.id,
  conversationId: run.conversationId,
  dueAt: run.dueAt.toISOString(),
  startedBy: run.startedBy,
  happened: happened.nullable().parse(run.happened),
  news: run.news,
  state: run.state,
  reason: pauseReason.nullable().parse(run.reason),
  missedBecause: run.missedBecause,
  computer: run.isAway || run.state === "missed" ? run.computer : null,
});

/** The newest first. */
export const runsOf = async (
  { routines }: WorkspaceRecords,
  routineId: string,
  limit: number,
): Promise<Array<RoutineRun>> => (await routines.runs(routineId, limit)).map(toRun);

/**
 * The last run of these routines, by the ID of each, and further back while all that were read failed. What
 * someone has read is the trouble since the first failure, so that has to be there.
 */
async function untilFirstFailure(
  routines: WorkspaceRecords["routines"],
  ids: Array<string>,
  limit = 1,
): Promise<Map<string, Array<RunRow>>> {
  const runs = Map.groupBy(await routines.recent(ids, limit), ({ routineId }) => routineId);
  const failing = ids.filter((id) => {
    const last = runs.get(id) ?? [];
    return last.length >= limit && areFailures(last);
  });
  return failing.length > 0
    ? new Map([...runs, ...(await untilFirstFailure(routines, failing, limit * 10))])
    : runs;
}

/**
 * How these routines stand: what keeps each from its work, and its newest time that was not skipped. The
 * inbox and every screen ask here, so a routine needs attention for as long as it has its line there.
 */
export async function standingOf<Seen extends SeenRoutine>(
  records: WorkspaceRecords,
  rows: Array<Seen>,
): Promise<Array<{ row: Seen; trouble: Array<RoutineTrouble>; last: RoutineRun | null }>> {
  if (rows.length === 0) {
    return [];
  }
  const runs = await untilFirstFailure(
    records.routines,
    rows.map(({ id }) => id),
  );
  const now = new Date();
  const standing = rows.map((row) => ({
    row,
    looksAt: looksDue(whens.parse(row.when), row.looked, row.stateAt),
  }));
  const waiting = new Map<string, { isHeldUp: boolean; isTaken: boolean; isAtWork: boolean }>();
  for (const { row, looksAt } of standing) {
    if ([row.nextAt, looksAt].some((at) => at && isLate(at, now))) {
      const place = await placeNow(records, row);
      const open = await records.routines.open(row.id);
      waiting.set(row.id, {
        isHeldUp: place.isBusy,
        isTaken: isTaken(place),
        isAtWork: await isAtWork(records, row, open, { withAside: true }),
      });
    }
  }
  return standing.map(({ row, looksAt }) => {
    const recent = runs.get(row.id) ?? [];
    const [last] = recent;
    const waits = waiting.get(row.id) ?? { isHeldUp: false, isTaken: false, isAtWork: false };
    const trouble = troubleOf({ ...row, ...waits, looksAt }, recent, now);
    return { row, trouble, last: last ? toRun(last) : null };
  });
}

type Standing = Awaited<ReturnType<typeof standingOf>>[number];

const listed = ({ row, trouble, last }: Standing): ListedRoutine => ({
  ...summaryOf(row),
  agent: row.agent,
  computer: row.harness === null ? null : { name: row.computer },
  pausedBy: row.pauser,
  trouble,
  last,
});

/** As this person sees it now. */
export async function describeRoutine(
  records: WorkspaceRecords,
  userId: string,
  routineId: string,
): Promise<Routine> {
  const { routines } = records;
  const [standing] = await standingOf(records, await routines.seenBy(userId, routineId));
  if (!standing) {
    throw new Problem("not_found");
  }
  const { row, last } = standing;
  const shown = listed(standing);
  const { ran, came } = await routines.lastTimes(routineId);
  // What an event or something new started stands beside the next run.
  const isAside = last?.startedBy === "event" || last?.startedBy === "change";
  const waitsIn = last?.state === "waits" && !isAside ? last.conversationId : null;
  return {
    ...shown,
    instruction: row.instruction,
    revision: row.revision,
    computer: shown.computer && { ...shown.computer, model: computerOf(row) ?? null },
    ranAt: ran?.toISOString() ?? null,
    cameAt: came?.toISOString() ?? null,
    endsWithNext: waitsIn !== null && !(await isKept(records, row, waitsIn)),
    owners: await routines.owners(routineId),
    alsoHear: row.alsoHear,
    runs: await runsOf(records, routineId, RUNS_SHOWN),
  };
}

export function listRoutines(
  { database }: Runtime,
  actor: Actor,
  { workspaceId }: { workspaceId: string },
): Promise<Array<ListedRoutine>> {
  return enter(database, { userId: actor.id, workspaceId, isSnapshot: true }, async ({ records }) =>
    (await standingOf(records, await records.routines.seenBy(actor.id))).map(listed),
  );
}

export function listAgentRoutines(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, agentId }: { workspaceId: string; agentId: string },
): Promise<Array<RoutineSummary>> {
  return enter(database, { userId: actor.id, workspaceId }, async ({ records }) =>
    (await records.routines.of(agentId)).map(summaryOf),
  );
}

interface Target {
  workspaceId: string;
  routineId: string;
}

export function readRoutine(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, routineId }: Target,
): Promise<Routine> {
  return enter(database, { userId: actor.id, workspaceId, isSnapshot: true }, ({ records }) =>
    describeRoutine(records, actor.id, routineId),
  );
}

export function readHistory(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, routineId }: Target,
  { before }: { before: HistoryPlace | null },
): Promise<RoutineHistory> {
  const request = { userId: actor.id, workspaceId, isSnapshot: true };
  return enter(database, request, async ({ records: { routines } }) => {
    if (!(await routines.find(routineId))) {
      throw new Problem("not_found");
    }
    const found = await routines.runs(routineId, HISTORY_LENGTH + 1, before);
    const runs = found.slice(0, HISTORY_LENGTH);
    const last = found.length > HISTORY_LENGTH ? runs.at(-1) : undefined;
    const work = new Map(
      (await routines.work(runs.map(({ id }) => id))).map((entry) => [entry.id, entry]),
    );
    return {
      runs: runs.map((run) => ({
        ...toRun(run),
        line: work.get(run.id)?.line ?? null,
        tookSeconds: work.get(run.id)?.tookSeconds ?? null,
      })),
      next: last ? { dueAt: last.dueAt.toISOString(), id: last.id } : null,
    };
  });
}
