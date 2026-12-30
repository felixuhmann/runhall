const clocks = new Map<string, Intl.DateTimeFormat>();
/** Making one takes far longer than using it, and the next time of a routine asks hundreds of times. */
function clockOf(timeZone: string): Intl.DateTimeFormat {
  const known = clocks.get(timeZone);
  if (known) {
    return known;
  }
  const clock = new Intl.DateTimeFormat("en", {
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
  });
  clocks.set(timeZone, clock);
  return clock;
}

/** How far the clocks of a time zone are ahead of UTC at this moment, in milliseconds. */
function offsetOf(timeZone: string, instant: number): number {
  const parts = clockOf(timeZone).formatToParts(instant);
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

interface Offset {
  /** From when on it holds. */
  at: number;
  offset: number;
}
/** Each offset between two moments, the one at the beginning first. None holds for less than a week. */
export function offsetsOf(timeZone: string, from: number, to: number): [Offset, ...Array<Offset>] {
  const week = 7 * 24 * 60 * 60_000;
  let offset = offsetOf(timeZone, from);
  const all: [Offset, ...Array<Offset>] = [{ at: from, offset }];
  for (let start = from; start < to; start += week) {
    const next = offsetOf(timeZone, start + week);
    if (next === offset) {
      continue;
    }
    let [before, at] = [start, start + week];
    while (at - before > 60_000) {
      const middle = before + Math.floor((at - before) / 120_000) * 60_000;
      if (offsetOf(timeZone, middle) === offset) {
        before = middle;
      } else {
        at = middle;
      }
    }
    all.push({ at, offset: next });
    offset = next;
  }
  return all;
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
