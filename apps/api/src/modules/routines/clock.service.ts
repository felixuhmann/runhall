import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { goesOn, lastCome, whens } from "@company/shared";
import type { MissedBecause, RoutineOutcome } from "@company/shared";
import type { Database } from "../../database/database.ts";
import { enterAs } from "../../database/gate.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { logFailure } from "../../platform/failure-log.ts";
import { hasPerson } from "../tools/reading.service.ts";
import { heldBackNow } from "./events.service.ts";
import { lookAtHappenings } from "./happenings.service.ts";
import { holdPlace, isAtWork } from "./place.service.ts";
import type { Place } from "./place.service.ts";
import type { RoutineRow } from "./routines.repository.ts";
import { isLate, STILL_USEFUL_MS } from "./routines.rules.ts";
import { beginRun, makeRoom, nextOf } from "./routines.service.ts";

const LOOK_MS = 10_000;
const HEALTH_MS = 5000;

const isOn = ({ when, runsLeft }: Pick<RoutineRow, "when" | "runsLeft">, nextAt: Date | null) =>
  goesOn({ when: whens.parse(when), runsLeft }, nextAt);

/** One that has no other time and waits for no event is over, whatever became of the last one. */
const moveTo = (
  { routines }: WorkspaceRecords,
  routine: Pick<RoutineRow, "id" | "when" | "runsLeft">,
  nextAt: Date | null,
) =>
  routines.change(routine.id, {
    runsLeft: routine.runsLeft,
    nextAt,
    ...(!isOn(routine, nextAt) && { state: "finished" }),
  });

/**
 * What becomes of a time that came. Two runs by time never stand side by side: while the last one
 * works, the time is skipped, and one that waits makes room. That needs the workspace alone, because it
 * walks down the tasks of that run. Without `isAlone`, it then does nothing yet and returns false.
 * While other work goes on in the thread where the routine answers, the time stays due, and the next
 * look comes back to it. Without `isForSomeone`, nobody is there for whom it could work.
 */
async function meet(
  records: WorkspaceRecords,
  routine: RoutineRow & { nextAt: Date },
  {
    now,
    isAlone,
    place,
    isForSomeone,
  }: { now: Date; isAlone: boolean; place: Place; isForSomeone: boolean },
): Promise<boolean> {
  const { routines } = records;
  const { id: routineId, nextAt: first } = routine;
  const last = lastCome(whens.parse(routine.when), first, { now, within: STILL_USEFUL_MS });
  const next = await nextOf(records, routine, now);
  /** Its people hear only of a time that was missed, so the last one never ends as anything else. */
  const pass = async (outcome: RoutineOutcome, because: MissedBecause) => {
    await routines.addRun({
      id: randomUUID(),
      routineId,
      dueAt: last ?? first,
      startedBy: "time",
      outcome: next ? outcome : { kind: "missed", because },
      endedAt: now,
    });
    await moveTo(records, routine, next);
    return true;
  };

  if (!isForSomeone && !next) {
    return pass({ kind: "missed", because: "access" }, "access");
  }
  if (!isForSomeone) {
    await moveTo(records, routine, next);
    return true;
  }
  const open = await routines.open(routineId);
  if (await isAtWork(records, routine, open)) {
    return pass({ kind: "skipped", reason: null }, "working");
  }
  const held = await heldBackNow(records, routine, now);
  if (held?.isOver && isOn(routine, next)) {
    await routines.pause(routineId, held.by, now);
    return true;
  }
  if (held) {
    return pass({ kind: "skipped", reason: held.by }, "failed");
  }
  if (!last) {
    const because = place.isBusy ? "busy" : "off";
    return pass({ kind: "missed", because }, because);
  }
  if (place.isBusy) {
    return true;
  }
  if (open.length > 0 && !isAlone) {
    return false;
  }
  await makeRoom(records, routine, { open, place });
  const left = { ...routine, runsLeft: routine.runsLeft && routine.runsLeft - 1 };
  const nextAt = await nextOf(records, left, now, last);
  const isDelayed = last > first || isLate(last, now);
  await beginRun(records, routine, {
    id: randomUUID(),
    dueAt: last,
    startedBy: "time",
    eventId: null,
    happened: null,
    news: null,
    isLast: !isOn(left, nextAt),
    late: isDelayed ? { since: first.toISOString(), at: now.toISOString() } : null,
  });
  await moveTo(records, left, nextAt);
  return true;
}

/** Its run, the job of that run and its next time commit together. */
async function startOne(
  database: Database,
  { workspaceId, id }: { workspaceId: string; id: string },
  at: Date,
) {
  const reader = await database.clock.reader(workspaceId, id);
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
        const found = await routines.find(id);
        const place = found && (await holdPlace(records, found));
        const routine = place && (await routines.lockDue(id, at));
        if (!routine) {
          return true;
        }
        const isForSomeone = await hasPerson(records, reader);
        return meet(records, routine, { now: at, isAlone: lock === true, place, isForSomeone });
      },
      lock,
    );
  if (!(await start("shared"))) {
    await start(true);
  }
}

/**
 * Starts what is due and what waits for something that happened. Any number of workers can do it at once.
 * Returns whether there is more to do at once.
 */
export async function lookAtClock(database: Database, at: Date): Promise<boolean> {
  await database.queue.ready();
  for (const due of await database.clock.due(at)) {
    await startOne(database, due, at).catch((error: unknown) => {
      logFailure("Starting a routine failed", error);
    });
  }
  const isMore = await lookAtHappenings(database, at);
  await database.clock.keep(at);
  return isMore;
}

/** Looks every ten seconds, and at once again while there is more to do. Returns how to stop. */
export function watchClock(database: Database): () => Promise<void> {
  const stopping = new AbortController();
  const { signal } = stopping;
  const work = async () => {
    while (!signal.aborted) {
      const isMore = await lookAtClock(database, new Date()).catch((error: unknown) => {
        logFailure("Looking which routines are due failed", error);
        return false;
      });
      if (!isMore) {
        await sleep(LOOK_MS, undefined, { signal }).catch(() => undefined);
      }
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
  const read = async () => ({ clockAt: (await database.clock.lastLook())?.toISOString() ?? null });
  let last: { answer: ReturnType<typeof read>; until: number } | undefined;
  return () => {
    if (!last || last.until <= performance.now()) {
      last = { answer: read(), until: performance.now() + HEALTH_MS };
    }
    return last.answer;
  };
}
