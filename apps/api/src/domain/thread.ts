import { THREAD_NAME_LENGTH } from "@company/shared";
import type { ActivityTarget, WorkThread } from "@company/shared";

/** What a thread can be the work on. */
export type WorkOn = { kind: "issue"; number: number } | ActivityTarget;

/** A thread that is the work on one of them, as its screen shows it. */
export type Work = WorkThread;

/** Where everyone in a thread has it. */
export type Place = "active" | "snoozed" | "settled";

/** How much of its first message names a thread without a title. */
export const NAME_LENGTH = THREAD_NAME_LENGTH;
/** A cut can halve a character, which PostgreSQL cannot store. */
export const nameFrom = (text: string) => text.slice(0, NAME_LENGTH).toWellFormed();

/** How far the clocks of a time zone are ahead of UTC at this moment, in milliseconds. */
function offsetOf(timeZone: string, instant: number): number {
  const parts = new Intl.DateTimeFormat("en", {
    timeZone,
    calendar: "gregory",
    numberingSystem: "latn",
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
  }).formatToParts(instant);
  const part = (wanted: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find(({ type }) => type === wanted)?.value);
  const local = Date.UTC(
    part("year"),
    part("month") - 1,
    part("day"),
    part("hour"),
    part("minute"),
    part("second"),
  );
  return local - Math.floor(instant / 1000) * 1000;
}

/** What clocks and calendars there show at this moment, for people and models. */
export const shownIn = (instant: string, timeZone: string) =>
  new Intl.DateTimeFormat("en", { dateStyle: "full", timeStyle: "short", timeZone }).format(
    new Date(instant),
  );

/**
 * The moment when clocks there show this local time, such as `2027-01-04T09:00`, or null for
 * anything else. A time that the change to summer time skips moves on by what the clocks skip.
 */
export function instantOf(local: string, timeZone: string): Date | null {
  const shown = Date.parse(local + "Z");
  // Also a day that the month does not have, which would become one of the next month.
  if (Number.isNaN(shown) || new Date(shown).toISOString().slice(0, 16) !== local) {
    return null;
  }
  const before = shown - offsetOf(timeZone, shown - 24 * 60 * 60 * 1000);
  const after = shown - offsetOf(timeZone, before);
  return new Date(offsetOf(timeZone, after) === shown - after ? after : before);
}
