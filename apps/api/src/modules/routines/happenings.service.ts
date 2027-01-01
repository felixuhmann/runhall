import { randomUUID } from "node:crypto";
import { issueStatus, mentionedIn, statusName, whens, withNames } from "@company/shared";
import type { Happened, RoutineEvent } from "@company/shared";
import type { Database } from "../../database/database.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { logFailure } from "../../platform/failure-log.ts";
import { hasPerson } from "../tools/reading.service.ts";
import { heldBackNow } from "./events.service.ts";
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
/** After so many that could not begin, the rest of a routine waits for the next look too. */
const FAILURES_AT_ONCE = 5;

interface Hearer {
  routine: RoutineRow;
  standing: Standing;
  failures: number;
}
interface Known {
  noted: Noted;
  event: RoutineEvent;
}

/** As its agent reads it, or null when it is gone or out of sight by now. */
async function read(
  { actors, routines }: WorkspaceRecords,
  { event, noted }: Known,
): Promise<Happened | null> {
  const found = await routines.happened(event, noted.id);
  if (!found) {
    return null;
  }
  const { at, from, to, text } = found;
  const names = await actors.names(mentionedIn(text ?? "").map((it) => it.id));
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
 * Takes the threads in which these routines answer, before any routine: whoever works in one can be about
 * to change a routine. All in the order of their IDs, as `holdBoth` does it.
 */
async function holdThreads(records: WorkspaceRecords, ids: Array<string>) {
  const { routines, runs, turns } = records;
  const answers = new Map<string, string>();
  for (const id of ids) {
    const found = await records.asRoutineReader(id, () => routines.find(id));
    if (found?.answersIn) {
      answers.set(found.answersIn, id);
    }
  }
  const threads = [...answers].toSorted(([one], [other]) => (one < other ? -1 : 1));
  for (const [thread] of threads) {
    await turns.holdTree(thread);
  }
  for (const [thread, id] of threads) {
    await records.asRoutineReader(id, () => runs.hold(thread));
  }
}

/** Takes these routines and says how they stand, without those that someone else has now. */
async function takeHearers(
  records: WorkspaceRecords,
  ids: Array<string>,
  { since, now }: { since: Date; now: Date },
) {
  const { routines } = records;
  await holdThreads(records, ids);
  const hearers = new Map<string, Hearer>();
  for (const id of ids) {
    await records.asRoutineReader(id, async (reader) => {
      const routine = await routines.lockFree(id);
      if (routine) {
        const { isBusy, left } = await holdPlace(records, routine);
        const standing = {
          state: routine.state,
          listensSince: routine.listensSince,
          isForSomeone: await hasPerson(records, reader),
          held: await heldBackNow(records, routine, now),
          isFree: !isBusy && !left,
          starts: await routines.startedBy(id, since),
        };
        hearers.set(id, { routine, standing, failures: 0 });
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
  const runsLeft = routine.runsLeft && routine.runsLeft - 1;
  const isLast = runsLeft === 0;
  const late = isLate(dueAt, now) ? { since: dueAt.toISOString(), at: now.toISOString() } : null;
  await beginRun(records, routine, { ...its, happened, news: null, isLast, late });
  await routines.change(routine.id, {
    runsLeft,
    ...(isLast && { state: "finished", nextAt: null }),
  });
  routine.runsLeft = runsLeft;
  standing.starts = [...standing.starts, { id: eventId, at: dueAt, isLimit: false }];
  standing.state = isLast ? "finished" : standing.state;
  return true;
}

/**
 * Has a routine answer an event, if it may. The event `stays` when it waits for a thread or the run could
 * not begin, and is `over` when the routine has nothing more to do with it.
 */
async function offer(
  records: WorkspaceRecords,
  hearer: Hearer,
  known: Known,
  now: Date,
): Promise<"begun" | "stays" | "over"> {
  const { routine, standing } = hearer;
  const next = startFor(known.noted, standing, now);
  if (next.does === "nothing") {
    return "over";
  }
  if (next.does === "wait") {
    const { id, at } = known.noted;
    standing.starts = [...standing.starts, { id, at, isLimit: false }];
    return "stays";
  }
  const did = await records.asRoutineReader(routine.id, () =>
    records.apart(() => carryOut(records, hearer, known, { next, now })),
  );
  if (did && "error" in did) {
    logFailure("Starting a routine after an event failed", did.error);
    hearer.failures += 1;
    return "stays";
  }
  return did?.done ? "begun" : "over";
}

/** A run works in this thread now, so no routine can answer there. One with null got its own thread. */
function occupy(answersIn: string | null, hearers: Iterable<Hearer>) {
  for (const { routine, standing } of hearers) {
    standing.isFree &&= answersIn === null || routine.answersIn !== answersIn;
  }
}

/**
 * What happened in one workspace. The runs and their jobs commit together with the end of what started
 * them, so a worker that dies leaves it as it was. It stays while a routine waits for a thread, is in
 * other hands or cannot begin, and once enough runs have begun. Returns whether there is more to do at
 * once.
 */
async function startIn(records: WorkspaceRecords, now: Date) {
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
  const ids = [...new Set(awaited.flatMap(({ by }) => by))].toSorted();
  const since = new Date((known[0]?.noted.at ?? now).getTime() - HOUR_MS);
  const hearers = await takeHearers(records, ids, { since, now });

  const stay = new Set<Noted>();
  let begun = 0;
  for (const { it, by } of awaited) {
    for (const id of by) {
      const hearer = hearers.get(id);
      if (!hearer || begun === RUNS_AT_ONCE || hearer.failures === FAILURES_AT_ONCE) {
        stay.add(it.noted);
        continue;
      }
      const became = await offer(records, hearer, it, now);
      if (became === "stays") {
        stay.add(it.noted);
      } else if (became === "begun") {
        begun += 1;
        occupy(hearer.routine.answersIn, hearers.values());
      }
    }
  }
  const over = all.filter((noted) => !stay.has(noted));
  await routines.forget(over);
  return begun === RUNS_AT_ONCE || (all.length === AT_ONCE && over.length > 0);
}

/** Starts what waits for something that happened. Returns whether there is more to do at once. */
export async function lookAtHappenings(database: Database, now: Date): Promise<boolean> {
  let isMore = false;
  for (const { workspaceId } of await database.clock.workspacesWithHappenings()) {
    const isMoreHere = await database
      .inWorkspace({ workspaceId }, (records) => startIn(records, now))
      .catch((error: unknown) => {
        logFailure("Looking at what happened in a workspace failed", error);
        return false;
      });
    isMore ||= isMoreHere;
  }
  return isMore;
}
