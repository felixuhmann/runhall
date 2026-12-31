import { randomUUID } from "node:crypto";
import { issueStatus, mentionedIn, statusName, whens, withNames } from "@company/shared";
import type { Happened, RoutineEvent } from "@company/shared";
import type { Database } from "../../database/database.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { logFailure } from "../../platform/failure-log.ts";
import { hasPerson, heldBackNow } from "./events.service.ts";
import { eventOf, isAwaited, startFor } from "./happenings.rules.ts";
import type { Next, Noted, Standing } from "./happenings.rules.ts";
import { holdPlace } from "./place.service.ts";
import type { RoutineRow } from "./routines.repository.ts";
import { HOUR_MS, isLate, LAST_LENGTH } from "./routines.rules.ts";
import { beginRun } from "./routines.service.ts";

/** So many are decided in one transaction. */
const AT_ONCE = 1000;
/** So many runs begin in it. A transaction that takes too long on a busy server would never end. */
const RUNS_AT_ONCE = 5;

interface Hearer {
  routine: RoutineRow;
  standing: Standing;
}
interface Known {
  noted: Noted;
  event: RoutineEvent;
}

/** As its agent reads it, or null when it is gone or out of sight by now. */
async function read(
  { routines, runs }: WorkspaceRecords,
  { event, noted }: Known,
): Promise<Happened | null> {
  const found = await routines.happened(event, noted.id);
  if (!found) {
    return null;
  }
  const { at, from, to, text } = found;
  const names = await runs.names(mentionedIn(text ?? "").map((it) => it.id));
  const named = (value: string | null) =>
    value !== null && event === "issue_moved" ? statusName[issueStatus.parse(value)] : value;
  return {
    ...found,
    at: at.toISOString(),
    from: named(from),
    to: named(to),
    text:
      text &&
      withNames(text, (it) => names.get(it))
        .slice(0, LAST_LENGTH)
        .toWellFormed(),
  };
}

/**
 * Takes these routines and says how they stand, without those that someone else has now. All their
 * threads come first: whoever works in one of them can be about to change a routine.
 */
async function takeHearers(
  records: WorkspaceRecords,
  ids: Array<string>,
  { since, now, at }: { since: Date; now: Date; at: (routineId: string) => void },
) {
  const { routines } = records;
  const places = new Map<string, boolean>();
  for (const id of ids) {
    at(id);
    await records.asRoutineReader(id, async () => {
      const found = await routines.find(id);
      if (found) {
        const { isBusy, left } = await holdPlace(records, found);
        places.set(id, !isBusy && !left);
      }
    });
  }
  const hearers = new Map<string, Hearer>();
  for (const [id, isFree] of places) {
    at(id);
    await records.asRoutineReader(id, async (reader) => {
      const routine = await routines.lockFree(id);
      if (routine) {
        const standing = {
          state: routine.state,
          stateAt: routine.stateAt,
          isForSomeone: await hasPerson(records, reader),
          held: await heldBackNow(records, routine, now),
          isFree,
          starts: await routines.startedBy(id, since),
          waiting: 0,
        };
        hearers.set(id, { routine, standing });
      }
    });
  }
  return hearers;
}

/** Does it, with the access of the routine, and keeps how the routine stands then. Returns whether a run began. */
async function carryOut(
  records: WorkspaceRecords,
  { routine, standing }: Hearer,
  known: Known,
  { next, now }: { next: Exclude<Next, { does: "nothing" | "wait" }>; now: Date },
): Promise<boolean> {
  const { routines } = records;
  const { id: eventId, at: dueAt } = known.noted;
  const its = { id: randomUUID(), dueAt, startedBy: "event", eventId } as const;
  if (next.does === "pause") {
    await routines.pause(routine.id, next.because, now);
    standing.state = "paused";
    return false;
  }
  if (next.does === "end") {
    const { outcome } = next;
    await routines.addRun({ ...its, routineId: routine.id, outcome, endedAt: now });
    const isLimit = outcome.kind === "missed" && outcome.because === "limit";
    standing.starts = [...standing.starts, { id: eventId, at: dueAt, isLimit }];
    return false;
  }
  const happened = await read(records, known);
  if (!happened) {
    return false;
  }
  routine.runsLeft = routine.runsLeft && routine.runsLeft - 1;
  const isLast = routine.runsLeft === 0;
  const late = isLate(dueAt, now) ? { since: dueAt.toISOString(), at: now.toISOString() } : null;
  await beginRun(records, routine, { ...its, happened, isLast, late });
  await routines.change(routine.id, {
    runsLeft: routine.runsLeft,
    ...(isLast && { state: "finished", nextAt: null }),
  });
  standing.starts = [...standing.starts, { id: eventId, at: dueAt, isLimit: false }];
  standing.state = isLast ? "finished" : standing.state;
  return true;
}

/**
 * What happened in one workspace. The runs and their jobs commit together with the end of what started
 * them, so a worker that dies leaves it as it was. It stays while a routine waits for a thread or is in
 * other hands, and once enough runs have begun. Returns whether there is more to do at once.
 */
async function startIn(
  records: WorkspaceRecords,
  now: Date,
  { without, at }: { without: ReadonlySet<string>; at: (routineId: string) => void },
) {
  const { routines } = records;
  await records.lockShared();
  const all = await routines.happenings(AT_ONCE);
  const known = all.flatMap((noted) => {
    const event = eventOf(noted);
    return event ? [{ noted, event }] : [];
  });
  const listening = known[0]
    ? (await routines.listening()).map(({ id, when }) => ({ id, when: whens.parse(when) }))
    : [];
  const awaited = known.map((it) => ({
    it,
    by: listening.filter(({ when }) => isAwaited(when, it.event, it.noted)).map(({ id }) => id),
  }));
  const ids = new Set(awaited.flatMap(({ by }) => by.filter((id) => !without.has(id))));
  const since = new Date((known[0]?.noted.at ?? now).getTime() - HOUR_MS);
  const hearers = await takeHearers(records, [...ids].toSorted(), { since, now, at });

  const stay = new Set<Noted>();
  let begun = 0;
  for (const { it, by } of awaited) {
    for (const id of by) {
      const hearer = hearers.get(id);
      if (!hearer || begun === RUNS_AT_ONCE) {
        stay.add(it.noted);
        continue;
      }
      const next = startFor(it.noted, hearer.standing, now);
      if (next.does === "nothing") {
        continue;
      }
      if (next.does === "wait") {
        hearer.standing.waiting += 1;
        stay.add(it.noted);
        continue;
      }
      at(id);
      if (await records.asRoutineReader(id, () => carryOut(records, hearer, it, { next, now }))) {
        begun += 1;
        const { answersIn } = hearer.routine;
        for (const { routine, standing } of hearers.values()) {
          standing.isFree &&= answersIn === null || routine.answersIn !== answersIn;
        }
      }
    }
  }
  const over = all.filter((noted) => !stay.has(noted));
  await routines.forget(over);
  return begun === RUNS_AT_ONCE || (all.length === AT_ONCE && over.length > 0);
}

/** One routine that cannot begin holds up no other. What it waits for stays until the next look. */
async function lookIn(database: Database, workspaceId: string, now: Date) {
  const failed = new Set<string>();
  for (;;) {
    const working: { id: string | null } = { id: null };
    try {
      return await database.inWorkspace({ workspaceId }, (records) =>
        startIn(records, now, {
          without: failed,
          at: (routineId) => {
            working.id = routineId;
          },
        }),
      );
    } catch (error) {
      logFailure("Starting a routine after an event failed", error);
      if (working.id === null) {
        return false;
      }
      failed.add(working.id);
    }
  }
}

/** Starts what waits for something that happened. Returns whether there is more to do at once. */
export async function lookAtHappenings(database: Database, now: Date): Promise<boolean> {
  let isMore = false;
  for (const { workspaceId } of await database.workspacesWithHappenings()) {
    isMore = (await lookIn(database, workspaceId, now)) || isMore;
  }
  return isMore;
}
