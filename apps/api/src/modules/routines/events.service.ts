import { issueStatus, mentionedIn, MOST_FAILURES, statusName, withNames } from "@company/shared";
import type { Happened, RoutineOutcome, When } from "@company/shared";
import type { z } from "zod";
import type { Reader } from "../../database/actors.ts";
import type { Database } from "../../database/database.ts";
import { enterAs } from "../../database/gate.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import type { Waiting } from "./events.repository.ts";
import { startCalled } from "./events.rules.ts";
import type { calledWhen } from "./events.rules.ts";
import { holdPlace } from "./place.service.ts";
import type { RoutineRow } from "./routines.repository.ts";
import { failuresIn, heldBack, isLate, LAST_LENGTH, STILL_USEFUL_MS } from "./routines.rules.ts";
import { beginRun } from "./routines.service.ts";

/** Runs that events started work side by side, so many can be newer than those that failed. */
const LOOKED_AT = 10 * MOST_FAILURES;

/** Nobody works for a person who can no longer use the agent. */
export const hasPerson = async ({ threads }: WorkspaceRecords, reader: Reader) =>
  !("agentId" in reader) ||
  !reader.privateTo ||
  (await threads.people(reader.agentId)).some(({ userId }) => userId === reader.privateTo);

/** The starts with their time zones and with what they name, or why one cannot be that. */
export async function startsCalled(
  { records, reader }: { records: WorkspaceRecords; reader: Reader },
  given: Array<z.output<typeof calledWhen>> | undefined,
  timeZone: string,
): Promise<Array<When> | string | undefined> {
  const isNamed = given?.some((start) => start.on === "event" && start.only);
  const known = {
    stages: isNamed ? await records.stages.all() : [],
    labels: isNamed ? await records.labels.all() : [],
    projects: isNamed ? await records.projects.choices() : [],
    people: isNamed
      ? (await records.members()).map(({ userId, user }) => ({ id: userId, name: user.name }))
      : [],
    me: "userId" in reader ? reader.userId : reader.privateTo,
  };
  const starts = given?.map((start) =>
    start.on === "event"
      ? startCalled(start, known)
      : { ...start, timeZone: start.timeZone ?? timeZone },
  );
  return (
    starts?.find((start) => typeof start === "string") ??
    starts?.filter((start) => typeof start !== "string")
  );
}

/** Why its last failures let no other run begin now. */
export const heldBackNow = async ({ routines }: WorkspaceRecords, routine: RoutineRow, now: Date) =>
  heldBack(failuresIn(await routines.recent([routine.id], LOOKED_AT), routine.stateAt), now);

/** As its agent reads it, or null when it is gone or out of sight by now. */
async function read(
  { routines, runs }: WorkspaceRecords,
  waiting: Waiting,
): Promise<Happened | null> {
  const found = await routines.happened(waiting);
  if (!found) {
    return null;
  }
  const { at, from, to, text } = found;
  const names = await runs.names(mentionedIn(text ?? "").map(({ id }) => id));
  const named = (value: string | null) =>
    value !== null && found.event === "issue_moved" ? statusName[issueStatus.parse(value)] : value;
  return {
    ...found,
    at: at.toISOString(),
    from: named(from),
    to: named(to),
    text:
      text &&
      withNames(text, (id) => names.get(id))
        .slice(0, LAST_LENGTH)
        .toWellFormed(),
  };
}

/**
 * What becomes of a start by an event. It takes the place of no other run and waits for none, except in
 * the one thread where its routine answers.
 */
async function begin(
  records: WorkspaceRecords,
  routine: RoutineRow,
  run: Waiting,
  { now, isFree, isForSomeone }: { now: Date; isFree: boolean; isForSomeone: boolean },
) {
  const { routines } = records;
  const end = (outcome: RoutineOutcome) => routines.end(run.id, outcome, now);
  if (routine.state !== "on") {
    return end({ kind: "stopped" });
  }
  if (!isForSomeone) {
    return end({ kind: "missed", because: "access" });
  }
  const held = await heldBackNow(records, routine, now);
  if (held?.isOver) {
    await routines.pause(routine.id, held.by, now);
    return end({ kind: "stopped" });
  }
  if (held) {
    return end({ kind: "skipped", reason: held.by });
  }
  if (!isFree) {
    return now.getTime() - run.dueAt.getTime() < STILL_USEFUL_MS
      ? undefined
      : end({ kind: "missed", because: "busy" });
  }
  const happened = await read(records, run);
  if (!happened) {
    return end({ kind: "stopped" });
  }
  const runsLeft = routine.runsLeft && routine.runsLeft - 1;
  const at = run.dueAt.toISOString();
  await beginRun(records, routine, {
    id: run.id,
    dueAt: run.dueAt,
    startedBy: "event",
    happened,
    isLast: runsLeft === 0,
    late: isLate(run.dueAt, now) ? { since: at, at: now.toISOString() } : null,
  });
  await routines.change(routine.id, {
    runsLeft,
    ...(runsLeft === 0 && { state: "finished", nextAt: null }),
  });
}

/** Its thread and the job of its run commit together, so another worker finds it begun or as it was. */
export async function startWaiting(
  database: Database,
  { workspaceId, routineId, id }: { workspaceId: string; routineId: string; id: string },
  now: Date,
) {
  const reader = await database.routineReader(workspaceId, routineId);
  if (!reader) {
    return;
  }
  await enterAs(
    database,
    workspaceId,
    reader,
    async ({ records }) => {
      const { routines } = records;
      const found = await routines.find(routineId);
      const place = found && (await holdPlace(records, found));
      const routine = place && (await routines.lockFree(routineId));
      // Another worker can have begun it before this one had the lock.
      const run = routine && (await routines.waiting(id));
      if (run) {
        await begin(records, routine, run, {
          now,
          isFree: !place.isBusy && !place.left,
          isForSomeone: await hasPerson(records, reader),
        });
      }
    },
    "shared",
  );
}
