import { z } from "zod";
import { instant, personName, routineStart, timeZone, uuid } from "./contracts.ts";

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
/** Minutes between two starts. Whoever needs an answer sooner asks for it. */
export const LEAST_MINUTES = 15;
const DAY_MINUTES = 24 * 60;

/** What a clock shows, such as 08:30. */
const clockTime = z
  .string()
  .regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/u, "Write the time as 08:30, with 24 hours.");
export const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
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
  z.strictObject({ at: z.array(clockTime).min(1).max(24) }),
  z
    .strictObject({
      every: z
        .int()
        .min(LEAST_MINUTES, `Leave at least ${LEAST_MINUTES} minutes between two starts.`)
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

export const when = z.discriminatedUnion("on", [
  z.strictObject({ on: z.literal("time"), days: startDays, times, timeZone }),
]);
export type When = z.infer<typeof when>;

function canMeet(one: StartDays, other: StartDays): boolean {
  return "week" in one && "week" in other ? one.week.some((day) => other.week.includes(day)) : true;
}

/** Two starts at the same time are one. Those in different time zones are not compared. */
function areApart(all: Array<When>): boolean {
  const starts = all.flatMap((each) =>
    clockTimes(each.times).map((time) => ({ ...each, minutes: minutesOf(time) })),
  );
  return starts.every((one, index) =>
    starts.slice(index + 1).every((other) => {
      const apart = Math.abs(one.minutes - other.minutes);
      return (
        apart === 0 ||
        apart >= LEAST_MINUTES ||
        one.timeZone !== other.timeZone ||
        !canMeet(one.days, other.days)
      );
    }),
  );
}
export const whens = z
  .array(when)
  .min(1, "Choose when it runs.")
  .max(MOST_STARTS, `A routine has at most ${MOST_STARTS} times.`)
  .refine(areApart, `Leave at least ${LEAST_MINUTES} minutes between two starts.`);

const name = personName.shape.name;
export const routineName = name;
const instruction = z.string().trim().min(1, "Say what to do.").max(10_000);

/** `finished` is one whose work is over. Only one that is on has a next time. */
export const routineState = z.enum(["on", "paused", "finished"]);
export type RoutineState = z.infer<typeof routineState>;
/** What can happen to one. Only its agent says that its work is over. */
export const routineChange = z.enum(["pause", "resume", "stop"]);
export type RoutineChange = z.infer<typeof routineChange>;

export const routineSettings = z.object({
  name,
  instruction,
  when: whens,
  /** Whether everyone who can use its agent sees it and its runs, or only one person. */
  isShared: z.boolean(),
});
export type RoutineSettings = z.infer<typeof routineSettings>;

export const routineSummary = routineSettings.omit({ instruction: true }).extend({
  id: uuid,
  state: routineState,
  nextAt: instant.nullable(),
});
export type RoutineSummary = z.infer<typeof routineSummary>;
/** Read from the thread of the run, which goes on after it. */
export const routineRunState = z.enum(["working", "waits", "paused", "done", "stopped"]);
export type RoutineRunState = z.infer<typeof routineRunState>;
export const routineRun = z.object({
  id: uuid,
  conversationId: uuid,
  dueAt: instant,
  startedBy: routineStart,
  state: routineRunState,
});
export type RoutineRun = z.infer<typeof routineRun>;

export const routine = routineSummary.extend({
  instruction,
  agentId: uuid,
  /** The newest at the beginning. */
  runs: z.array(routineRun),
});
export type Routine = z.infer<typeof routine>;

export const changeRoutineInput = z.object({ change: routineChange.extract(["pause", "resume"]) });
/** The client picks the ID, so that repeating the request starts no second run. */
export const startRoutineInput = z.object({ runId: uuid });
