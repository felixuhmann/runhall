import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { lastCome, whens } from "@company/shared";
import type { RoutineOutcome } from "@company/shared";
import { failuresIn, heldBack, isLate, STILL_USEFUL_MS } from "../domain/routine.ts";
import type { Database, Reader } from "../repositories/database.ts";
import type { RoutineRow } from "../repositories/routine-records.ts";
import type { WorkspaceRecords } from "../repositories/workspace-records.ts";
import { logFailure } from "./failure-log.ts";
import { enterAs } from "./gate.ts";
import { beginRun, endRuns, nextOf } from "./routines.ts";

const LOOK_MS = 10_000;
const HEALTH_MS = 5000;

/** Nobody works for a person who can no longer use the agent. */
const isForSomeone = async ({ threads }: WorkspaceRecords, reader: Reader) =>
  !("agentId" in reader) ||
  !reader.privateTo ||
  (await threads.people(reader.agentId)).some(({ userId }) => userId === reader.privateTo);

/**
 * What becomes of a time that came. Two runs of a routine never stand side by side: while the last one
 * works, the time is skipped, and one that waits makes room. That needs the workspace alone, because it
 * walks down the tasks of that run. Without `isAlone`, it then does nothing yet and says so.
 */
async function meet(
  records: WorkspaceRecords,
  routine: RoutineRow & { nextAt: Date },
  { now, isAlone }: { now: Date; isAlone: boolean },
): Promise<"goes_on" | "pauses" | "needs_workspace"> {
  const { routines } = records;
  const { id: routineId, nextAt: first } = routine;
  const last = lastCome(whens.parse(routine.when), first, { now, within: STILL_USEFUL_MS });
  const pass = async (outcome: RoutineOutcome) => {
    await routines.addRun({
      id: randomUUID(),
      routineId,
      dueAt: last ?? first,
      startedBy: "time",
      outcome,
      endedAt: now,
    });
    return "goes_on" as const;
  };

  const open = await routines.open(routineId);
  if (open.some(({ isWorking }) => isWorking)) {
    return pass({ kind: "skipped", reason: null });
  }
  const held = heldBack(failuresIn(await routines.recent([routineId]), routine.stateAt), now);
  if (held?.isOver) {
    await routines.change(routineId, {
      state: "paused",
      stateAt: now,
      pausedBecause: held.by,
      nextAt: null,
    });
    return "pauses";
  }
  if (held) {
    return pass({ kind: "skipped", reason: held.by });
  }
  if (!last) {
    return pass({ kind: "missed" });
  }
  if (open.length > 0 && !isAlone) {
    return "needs_workspace";
  }
  await endRuns(records, open);
  const isDelayed = last > first || isLate(last, now);
  await beginRun(records, routine, {
    id: randomUUID(),
    dueAt: last,
    startedBy: "time",
    late: isDelayed ? { since: first.toISOString(), at: now.toISOString() } : null,
  });
  return "goes_on";
}

/** Its run, the job of that run and its next time commit together. */
async function startOne(
  database: Database,
  { workspaceId, id }: { workspaceId: string; id: string },
  at: Date,
) {
  const reader = await database.routineReader(workspaceId, id);
  if (!reader) {
    return;
  }
  const start = (lock: true | "shared") =>
    enterAs(
      database,
      workspaceId,
      reader,
      async ({ records }) => {
        const { routines } = records;
        const routine = await routines.lockDue(id, at);
        if (!routine) {
          return null;
        }
        const became = (await isForSomeone(records, reader))
          ? await meet(records, routine, { now: at, isAlone: lock === true })
          : "goes_on";
        if (became === "goes_on") {
          const nextAt = await nextOf(records, id, whens.parse(routine.when), at);
          await routines.change(id, { nextAt });
        }
        return became;
      },
      lock,
    );
  if ((await start("shared")) === "needs_workspace") {
    await start(true);
  }
}

/** Starts what is due at this moment. Any number of workers can do it at once. */
export async function lookAtClock(database: Database, at: Date) {
  await database.queue.ready();
  for (const due of await database.dueRoutines(at)) {
    await startOne(database, due, at).catch((error: unknown) => {
      logFailure("Starting a routine failed", error);
    });
  }
  await database.keepClock(at);
}

/** Looks every ten seconds. Returns how to stop. */
export function watchClock(database: Database): () => Promise<void> {
  const stopping = new AbortController();
  const { signal } = stopping;
  const work = async () => {
    while (!signal.aborted) {
      await lookAtClock(database, new Date()).catch((error: unknown) => {
        logFailure("Looking which routines are due failed", error);
      });
      await sleep(LOOK_MS, undefined, { signal }).catch(() => undefined);
    }
  };
  const working = work();
  return () => {
    stopping.abort();
    return working;
  };
}

/** Anyone can ask as often as they like, so everyone hears the same answer for five seconds. */
export function healthOf(database: Database) {
  const read = async () => ({ clockAt: (await database.clockAt())?.toISOString() ?? null });
  let last: { answer: ReturnType<typeof read>; until: number } | undefined;
  return () => {
    if (!last || last.until <= performance.now()) {
      last = { answer: read(), until: performance.now() + HEALTH_MS };
    }
    return last.answer;
  };
}
