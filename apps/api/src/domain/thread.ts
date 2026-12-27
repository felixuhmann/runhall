import { isUnderWay } from "@company/shared";
import type { RunStatus } from "@company/shared";

/** Where everyone in a thread has it. */
export type Place = "active" | "snoozed" | "settled";

interface Work {
  run: { id: string; status: RunStatus };
  /** Null for Ask. */
  agentId: string | null;
  /** The tasks whose results are not back yet. */
  tasks: Array<{ agentId: string; state: string }>;
}

/**
 * Who works in a thread, so that it cannot be settled now. An agent can settle the thread of `ownRunId`, its own
 * work, and that counts once the work ends. A task that is
 * paused holds nothing up. One that waits for an answer does, through its open card.
 */
export const blockersOf = ({ run, agentId, tasks }: Work, ownRunId: string | null) => [
  ...new Set([
    ...(isUnderWay(run.status) && run.id !== ownRunId ? [agentId] : []),
    ...tasks.filter(({ state }) => state !== "waiting").map((task) => task.agentId),
  ]),
];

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
