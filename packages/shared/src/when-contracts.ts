import { z } from "zod";
import { timeZone } from "./contracts.ts";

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

/** Minutes between two starts. Whoever needs an answer sooner asks for it. */
export const LEAST_MINUTES = 15;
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
