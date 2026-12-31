import { z } from "zod";
import { personName } from "../accounts/account.ts";
import { instantOf } from "../local-time.ts";
import { namedAgent } from "../names.ts";
import { instant, id, timeZone } from "../primitives.ts";
import { pauseReason } from "../threads/run.ts";
import { routineRef, routineStart } from "./ref.ts";

export const weekday = z.enum([
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
]);
export type Weekday = z.infer<typeof weekday>;

const MOST_STARTS = 8;
/** Minutes from one start by time to the next. Whoever needs an answer sooner asks for it. */
export const LEAST_MINUTES = 15;
const TOO_CLOSE = `Leave at least ${LEAST_MINUTES} minutes between two starts.`;
const DAY_MINUTES = 24 * 60;

/** What a clock shows, such as 08:30. */
const clockTime = z
  .string()
  .regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/u, "Write the time as 08:30, with 24 hours.");
const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
const timeOf = (minutes: number) =>
  [Math.floor(minutes / 60), minutes % 60].map((part) => String(part).padStart(2, "0")).join(":");

/** `last` is the last day of each month. A month without the 31st has no start on it. */
const startDays = z.union([
  z.strictObject({ week: z.array(weekday).min(1).max(7) }),
  z.strictObject({
    month: z
      .array(z.union([z.int().min(1).max(31), z.literal("last")]))
      .min(1)
      .max(31),
  }),
]);
export type StartDays = z.infer<typeof startDays>;

/** `every` counts minutes from the first time to the last one, both included. */
const times = z.union([
  z.strictObject({
    at: z
      .array(clockTime)
      .min(1)
      .max(24)
      .refine((at) => {
        const minutes = [...new Set(at)].map(minutesOf).toSorted((one, other) => one - other);
        return minutes.every(
          (each, index) => index === 0 || each - (minutes[index - 1] ?? 0) >= LEAST_MINUTES,
        );
      }, TOO_CLOSE),
  }),
  z
    .strictObject({
      every: z
        .int()
        .min(LEAST_MINUTES, TOO_CLOSE)
        .max(DAY_MINUTES / 2),
      from: clockTime,
      to: clockTime,
    })
    .refine(({ from, to }) => from < to, "The last time has to be later than the first."),
]);
export type Times = z.infer<typeof times>;

/** What clocks show at each start of a day, the first one at the beginning. */
export function clockTimes(of: Times): Array<string> {
  if ("at" in of) {
    return [...new Set(of.at)].toSorted();
  }
  const [first, last] = [minutesOf(of.from), minutesOf(of.to)];
  return Array.from({ length: Math.floor((last - first) / of.every) + 1 }, (_, index) =>
    timeOf(first + index * of.every),
  );
}

/** What clocks and calendars show, such as 2027-01-07T09:00. */
const clockDate = z
  .string()
  .refine((at) => instantOf(at, "UTC") !== null, "Write the day and time as 2027-01-07T09:00.");

export const when = z.discriminatedUnion("on", [
  z.strictObject({ on: z.literal("time"), days: startDays, times, timeZone }),
  z.strictObject({ on: z.literal("once"), at: clockDate, timeZone }),
]);
export type When = z.infer<typeof when>;
/** One that comes again and again. */
export type Repeated = Extract<When, { on: "time" }>;

export const whens = z
  .array(when)
  .min(1, "Choose when it runs.")
  .max(MOST_STARTS, `A routine has at most ${MOST_STARTS} times.`);

const name = personName.shape.name;
/** How many more times it runs by time. Null when nothing but a person or its agent ends it. */
const runsLeft = z.int().min(0).max(1000).nullable();
const instruction = z.string().trim().min(1, "Say what to do.").max(10_000);

/** `finished` is one whose work is over. Only one that is on has a next time. */
const routineState = z.enum(["on", "paused", "finished"]);
export type RoutineState = z.infer<typeof routineState>;
/** What can happen to one. `stop` ends it, because its work is over or nobody wants it any more. */
export const routineChange = z.enum(["pause", "resume", "stop"]);
export type RoutineChange = z.infer<typeof routineChange>;

export const routineSettings = z.object({
  name,
  instruction,
  when: whens,
  /** Whether everyone who can use its agent sees it and its runs, or only one person. */
  isShared: z.boolean(),
  runsLeft,
  /** The thread in which every run answers. It never changes. Null opens a new one for each. */
  answersIn: id.nullable(),
});
export type RoutineSettings = z.infer<typeof routineSettings>;

export const routineSummary = routineSettings.omit({ instruction: true }).extend({
  id,
  state: routineState,
  /** Why Runhall paused it. Null when a person did, and while it is not paused. */
  pausedBecause: pauseReason.nullable(),
  nextAt: instant.nullable(),
});
export type RoutineSummary = z.infer<typeof routineSummary>;
/**
 * Why a time was missed. Runhall was off, the computer of the run was away until the next time, or other
 * work went on in the thread where the routine answers. The last time of a routine is missed instead of
 * skipped, because no other one makes up for it: the last run still worked, or it failed and its plan
 * did not work yet, or its person had no access to the agent.
 */
const missedBecause = z.enum(["off", "away", "busy", "working", "failed", "access"]);
export type MissedBecause = z.infer<typeof missedBecause>;
/**
 * What no thread can say about a time. It was skipped because the last run still worked, or for the
 * reason why the plan of its person does not work yet. A run expired when the next one came before
 * anyone answered, and it failed when nobody continued it.
 */
const routineOutcome = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("missed"), because: missedBecause }),
  z.object({ kind: z.literal("skipped"), reason: pauseReason.nullable() }),
  z.object({ kind: z.literal("expired") }),
  z.object({ kind: z.literal("failed"), reason: pauseReason }),
]);
export type RoutineOutcome = z.infer<typeof routineOutcome>;
/** From its outcome, or else from the thread of the run. A failed one can still be continued there. */
export const routineRunState = z.enum([
  "working",
  "waits",
  "done",
  "stopped",
  "missed",
  "skipped",
  "expired",
  "failed",
]);
export type RoutineRunState = z.infer<typeof routineRunState>;
const routineRun = z.object({
  id,
  /** Null for a time that brought no run. */
  conversationId: id.nullable(),
  dueAt: instant,
  startedBy: routineStart,
  state: routineRunState,
  /** Why it failed, or why the plan of its person did not work when it was skipped. */
  reason: pauseReason.nullable(),
  /** Null unless it was missed. */
  missedBecause: missedBecause.nullable(),
  /** The name of the computer that it waits for, or that was away until the next time. */
  computer: z.string().nullable(),
});
export type RoutineRun = z.infer<typeof routineRun>;

export const changeRoutineInput = z.object({ change: routineChange });
/** The client picks the ID, so that repeating the request starts no second run. */
export const startRoutineInput = z.object({ runId: id });

/** After so many failed runs in a row, Runhall pauses a routine. */
export const MOST_FAILURES = 5;

/** What keeps a routine from its work. */
const routineTrouble = z.discriminatedUnion("kind", [
  /** Only one whose computer was away has a thread. */
  z.object({
    kind: z.literal("missed"),
    because: missedBecause,
    dueAt: instant,
    conversationId: id.nullable(),
    computer: z.string().nullable(),
    at: instant,
  }),
  /** The newest of the runs that failed one after the other, and when the first of them did. */
  z.object({ kind: z.literal("failed"), conversationId: id, reason: pauseReason, at: instant }),
  z.object({ kind: z.literal("paused"), reason: pauseReason, at: instant }),
  /** Tools that its agent cannot use now, such as those of an account that is signed out. */
  z.object({ kind: z.literal("unavailable"), reasons: z.array(z.string()).min(1), at: instant }),
  /** Its time passed and no run began, because no worker looks at the clock. */
  z.object({ kind: z.literal("overdue"), dueAt: instant, at: instant }),
]);
export type RoutineTrouble = z.infer<typeof routineTrouble>;
/** What the caller has not seen yet, the newest first. Each trouble is one item, however long it lasts. */
export const routineNews = z.object({
  routine: routineRef,
  agent: namedAgent,
  items: z.array(routineTrouble).min(1),
});
export type RoutineNews = z.infer<typeof routineNews>;

const person = z.object({ id, name: z.string() });

/** One among all that the caller sees. */
export const listedRoutine = routineSummary.extend({
  agent: namedAgent,
  /** The computer of its person on which it runs. Its name is null once that was removed. */
  computer: z.object({ name: z.string().nullable() }).nullable(),
  /** The person who paused it, or for whom its agent did. */
  pausedBy: person.nullable(),
  /** What keeps it from its work and the caller has not marked as read, the newest first. */
  trouble: z.array(routineTrouble),
  /** The newest time that was not skipped. */
  last: routineRun.nullable(),
});
export type ListedRoutine = z.infer<typeof listedRoutine>;

export const routine = listedRoutine.extend({
  instruction,
  /** Whether what `last` waits for ends when the next run begins. Not in a thread of a person. */
  endsWithNext: z.boolean(),
  /** Who hears about it. */
  owner: person,
  /** The newest at the beginning. */
  runs: z.array(routineRun),
});
export type Routine = z.infer<typeof routine>;

/** One in Trash. Everyone who sees it can restore it, and it does not run by itself then. */
export const trashedRoutine = routineRef.extend({
  agent: namedAgent,
  /** Whether everyone who can use its agent has it, or only the caller. */
  isShared: z.boolean(),
  daysLeft: z.int(),
});
export type TrashedRoutine = z.infer<typeof trashedRoutine>;

/** A run as the history shows it. */
const pastRun = routineRun.extend({
  /** What it had to say, in one line. */
  line: z.string().nullable(),
  /** How long its agent was at it, without the time that it waited for an answer or a task. */
  tookSeconds: z.number().nullable(),
});
export type PastRun = z.infer<typeof pastRun>;
export const routineHistoryInput = z.object({
  /** The time of the last run of the page before. Null for the newest ones. */
  before: instant.nullable(),
});
export const routineHistory = z.object({
  runs: z.array(pastRun),
  /** Null on the last page. */
  next: instant.nullable(),
});
export type RoutineHistory = z.infer<typeof routineHistory>;
