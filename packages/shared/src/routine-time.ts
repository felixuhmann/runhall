import { dayAfter, todayIn } from "./issue-filter.ts";
import { instantOf, offsetsOf } from "./local-time.ts";
import { clockTimes, LEAST_MINUTES, weekday } from "./when-contracts.ts";
import type { StartDays, Times, Weekday, When } from "./when-contracts.ts";

/** The longest wait is from one 31st to the next, such as from March to May. */
const FARTHEST_DAYS = 62;

function isOn(days: StartDays, day: string): boolean {
  if ("month" in days) {
    return (
      days.month.includes(Number(day.slice(8))) ||
      (days.month.includes("last") && dayAfter(day, 1).endsWith("-01"))
    );
  }
  const name = weekday.options.at(new Date(day).getUTCDay() - 1);
  return name !== undefined && days.week.includes(name);
}

/** The first time of one start that is later than a moment. */
function nextOf({ days, times, timeZone }: When, after: Date): Date {
  const today = todayIn(timeZone, after);
  const hours = clockTimes(times);
  let next: Date | null = null;
  let farthest = FARTHEST_DAYS;
  // A time that clocks skip can move on past midnight, so a day can end after the next one begins.
  for (let ahead = -1; ahead <= farthest; ahead += 1) {
    const day = dayAfter(today, ahead);
    if (!isOn(days, day)) {
      continue;
    }
    for (const hour of hours) {
      const instant = instantOf(`${day}T${hour}`, timeZone);
      if (instant && instant > after && (!next || instant < next)) {
        next = instant;
      }
    }
    if (next) {
      farthest = Math.min(farthest, ahead + 1);
    }
  }
  if (!next) {
    throw new Error("This start has no day");
  }
  return next;
}

/**
 * When a routine runs next, always later than `after`. It keeps the time that clocks show all year.
 * A time that they skip moves on, and one that they show twice counts once.
 */
export function nextTime(whens: Array<When>, after: Date): Date {
  return new Date(Math.min(...whens.map((when) => nextOf(when, after).getTime())));
}

const listed = new Intl.ListFormat("en", { type: "conjunction" });
const ordinal = new Intl.PluralRules("en", { type: "ordinal" });
const ENDINGS: Record<string, string> = { one: "st", two: "nd", few: "rd" };
const nameOf = (day: Weekday) => `${day.slice(0, 1).toUpperCase()}${day.slice(1)}s`;
const isWeekend = (day: Weekday) => day === "saturday" || day === "sunday";

function daysInWords(days: StartDays): string {
  if ("month" in days) {
    const dates = [...new Set(days.month)]
      .toSorted((one, other) => (one === "last" ? 32 : one) - (other === "last" ? 32 : other))
      .map((date) =>
        date === "last" ? "the last day" : `the ${date}${ENDINGS[ordinal.select(date)] ?? "th"}`,
      );
    return `On ${listed.format(dates)} of each month`;
  }
  const chosen = weekday.options.filter((day) => days.week.includes(day));
  if (chosen.length === weekday.options.length) {
    return "Every day";
  }
  if (chosen.length === 5 && !chosen.some(isWeekend)) {
    return "Weekdays";
  }
  return chosen.length === 2 && chosen.every(isWeekend)
    ? "Weekends"
    : listed.format(chosen.map(nameOf));
}

function timesInWords(times: Times): string {
  if ("at" in times) {
    return `at ${listed.format(clockTimes(times))}`;
  }
  const { every, from, to } = times;
  const hours = every / 60;
  const often =
    every === 60 ? "hour" : Number.isInteger(hours) ? `${hours} hours` : `${every} minutes`;
  return `every ${often}, ${from} to ${to}`;
}

/** Such as Weekdays at 08:30, or Every hour, 08:00 to 18:00. */
export function whenInWords({ days, times }: When): string {
  const [on, at] = [daysInWords(days), timesInWords(times)];
  return on === "Every day" && "every" in times
    ? at.slice(0, 1).toUpperCase() + at.slice(1)
    : `${on} ${at}`;
}
export const whensInWords = (whens: Array<When>) => whens.map(whenInWords).join(" · ");

/** Such as Vienna time. */
export const zoneInWords = (timeZone: string) =>
  `${timeZone.slice(timeZone.lastIndexOf("/") + 1).replaceAll("_", " ")} time`;

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** After 28 years the days of the week, the dates and the changes of the clocks fall together again. */
const CYCLE = (28 * 365 + 7) * DAY;

interface Start {
  when: When;
  /** What clocks should show. */
  hour: string;
  at: number;
}

/**
 * How clocks go around each day, for days in order. Two days with the same words have the same times.
 */
function clocksOf(timeZone: string, from: number): (day: number) => string {
  const [first, ...changes] = offsetsOf(timeZone, from - 7 * DAY, from + CYCLE + 7 * DAY);
  let offset = first.offset;
  return (day) => {
    const [next] = changes;
    if (!next || next.at > day + 3 * DAY) {
      return `${offset}`;
    }
    if (next.at > day - 2 * DAY) {
      return `${offset} ${next.at - day} ${next.offset}`;
    }
    ({ offset } = next);
    changes.shift();
    return `${offset}`;
  };
}

const named = ({ when, hour }: Start, isZoneNamed: boolean) =>
  `“${daysInWords(when.days)} at ${hour}${isZoneNamed ? `, ${zoneInWords(when.timeZone)}` : ""}”`;

function closeInWords(one: Start, other: Start): string {
  const minutes = (other.at - one.at) / MINUTE;
  const isZoneNamed = one.when.timeZone !== other.when.timeZone;
  const { timeZone } = other.when;
  const day = new Intl.DateTimeFormat("en", { dateStyle: "long", timeZone }).format(other.at);
  const skipped = [one, other].find(
    ({ when, hour, at }) =>
      new Intl.DateTimeFormat("en", {
        timeStyle: "short",
        hourCycle: "h23",
        timeZone: when.timeZone,
      }).format(at) !== hour,
  );
  return [
    `Leave at least ${LEAST_MINUTES} minutes between two starts.`,
    `${named(one, isZoneNamed)} and ${named(other, isZoneNamed)} are only ${minutes} ${minutes === 1 ? "minute" : "minutes"} apart on ${day}.`,
    ...(skipped ? [`Clocks skip ${skipped.hour} there on that day.`] : []),
  ].join(" ");
}

/**
 * Says which two starts are the first with less than 15 minutes between them, or null. Two at the same
 * moment are one. It compares the real times of every day until the calendar repeats. Days on which
 * the same starts fall and the clocks go the same way are worked out once, so that a form can ask at
 * each key.
 */
export function closeStarts(whens: Array<When>, now: Date): string | null {
  const from = Date.parse(todayIn("UTC", now));
  const zones = [...new Set(whens.map(({ timeZone }) => timeZone))].map((timeZone) => ({
    timeZone,
    clocksOn: clocksOf(timeZone, from),
  }));
  const compared = new Set<string>();
  /** Milliseconds from the beginning of a day in UTC. */
  const known = new Map<string, Array<Start>>();
  let days: Array<{ day: number; shape: string; starts: Array<Start> }> = [];
  for (let day = from; day < from + CYCLE + 2 * DAY; day += DAY) {
    const date = new Date(day).toISOString().slice(0, 10);
    const clocks = new Map(zones.map(({ timeZone, clocksOn }) => [timeZone, clocksOn(day)]));
    const starting = whens.flatMap((when, index) =>
      isOn(when.days, date) ? [{ when, key: `${index} ${clocks.get(when.timeZone)}` }] : [],
    );
    const starts = starting.flatMap(({ when, key }) => {
      const found =
        known.get(key) ??
        clockTimes(when.times).flatMap((hour) => {
          const instant = instantOf(`${date}T${hour}`, when.timeZone);
          return instant ? [{ when, hour, at: instant.getTime() - day }] : [];
        });
      known.set(key, found);
      return found;
    });
    // Somewhere a day still goes on when the second one after it begins elsewhere.
    days = [...days.slice(-2), { day, shape: starting.map(({ key }) => key).join(), starts }];
    const shape = days.map((each) => each.shape).join(";");
    if (compared.has(shape)) {
      continue;
    }
    compared.add(shape);
    const all = days
      .flatMap((each) => each.starts.map((start) => ({ ...start, at: each.day + start.at })))
      .toSorted((one, other) => one.at - other.at);
    for (const [index, other] of all.entries()) {
      const one = all[index - 1];
      if (one && one.at !== other.at && other.at - one.at < LEAST_MINUTES * MINUTE) {
        return closeInWords(one, other);
      }
    }
  }
  return null;
}
