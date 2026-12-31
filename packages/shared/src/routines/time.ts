import { dayAfter, todayIn } from "../issues/filter.ts";
import { instantOf } from "../local-time.ts";
import { eventInWords } from "./event-start.ts";
import { clockTimes, LEAST_MINUTES, weekday } from "./routine.ts";
import type { Repeated, StartDays, Times, Weekday, When } from "./routine.ts";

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

/** The first time of a start that repeats which is later than a moment. */
function nextRepeated({ days, times, timeZone }: Repeated, after: Date): Date {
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

function nextOf(when: When, after: Date): Date | null {
  if (when.on === "time") {
    return nextRepeated(when, after);
  }
  if (when.on === "event") {
    return null;
  }
  const once = instantOf(when.at, when.timeZone);
  return once && once > after ? once : null;
}

/**
 * When a routine runs next, always later than `after`. Null when it runs only at times that have
 * passed, or when something happens. It keeps the time that clocks show all year. A time that they skip moves on, and one that
 * they show twice counts once.
 */
export function nextTime(whens: Array<When>, after: Date): Date | null {
  const times = whens.flatMap((when) => nextOf(when, after)?.getTime() ?? []);
  return times.length > 0 ? new Date(Math.min(...times)) : null;
}

/**
 * When it runs after the time that just came. A start less than 15 minutes after that one is left
 * out, whatever brought the two together: other days, other time zones or a change of the clocks.
 */
export function timeAfter(whens: Array<When>, last: Date, now: Date): Date | null {
  const least = last.getTime() + LEAST_MINUTES * 60_000 - 1;
  return nextTime(whens, new Date(Math.max(now.getTime(), least)));
}

/**
 * The last time that has come by `now`, from `first` on, which has come. Null when that was as long ago
 * as `within` says, in milliseconds.
 */
export function lastCome(
  whens: Array<When>,
  first: Date,
  { now, within }: { now: Date; within: number },
): Date | null {
  const since = now.getTime() - within;
  const isRecent = first.getTime() > since;
  let last = isRecent ? first : null;
  let next = isRecent ? timeAfter(whens, first, first) : nextTime(whens, new Date(since));
  while (next && next <= now) {
    last = next;
    next = timeAfter(whens, next, next);
  }
  return last;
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

const onceDay = new Intl.DateTimeFormat("en-GB", {
  weekday: "short",
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});
const onceInWords = (at: string) =>
  `Once, on ${onceDay.format(new Date(`${at}Z`)).replace(",", "")} at ${at.slice(11)}`;

/**
 * Such as Weekdays at 08:30, Every hour, 08:00 to 18:00, Once, on Thu 7 Jan at 09:00, or When a deal is
 * added.
 */
export function whenInWords(when: When): string {
  if (when.on === "once") {
    return onceInWords(when.at);
  }
  if (when.on === "event") {
    return eventInWords(when);
  }
  const { days, times } = when;
  const [on, at] = [daysInWords(days), timesInWords(times)];
  return on === "Every day" && "every" in times
    ? at.slice(0, 1).toUpperCase() + at.slice(1)
    : `${on} ${at}`;
}
/** How many are left, for one that runs a number of times. */
export const runsInWords = (runsLeft: number) =>
  runsLeft === 1 ? "One run left" : `${runsLeft} runs left`;
export const whensInWords = (whens: Array<When>) => whens.map(whenInWords).join(" · ");

/** Whether something that happens can start it. */
export const hasEvents = (whens: Array<When>) => whens.some(({ on }) => on === "event");

/** Such as Vienna time. */
export const zoneInWords = (timeZone: string) =>
  `${timeZone.slice(timeZone.lastIndexOf("/") + 1).replaceAll("_", " ")} time`;
