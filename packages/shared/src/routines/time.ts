import { dayAfter, todayIn } from "../days.ts";
import { instantOf } from "../local-time.ts";
import { changeInWords, everyInWords, LEAST_MINUTES } from "./change-start.ts";
import { eventInWords } from "./event-start.ts";
import { clockTimes, weekday } from "./routine.ts";
import type { Repeated, StartDays, Timed, Times, Weekday, When } from "./routine.ts";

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

/** Whether it comes at a time, and not when something happens or is new. */
export const isTimed = (when: When): when is Timed => when.on === "time" || when.on === "once";

function nextOf(when: When, after: Date): Date | null {
  if (when.on === "time") {
    return nextRepeated(when, after);
  }
  if (!isTimed(when)) {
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

/** When the clock last began a run, and the last time that came at all, also without one. */
export interface LastTimes {
  ran: Date | null;
  came: Date | null;
}

/**
 * When it runs next, after whatever changed it: never less than 15 minutes after the last run by time, and
 * never a time again that came already. Null when it has no run or no time left.
 */
export function nextStart(
  { when, runsLeft }: { when: Array<When>; runsLeft: number | null },
  last: LastTimes | null,
  now: Date,
): Date | null {
  if (runsLeft === 0) {
    return null;
  }
  const { ran, came } = last ?? { ran: null, came: null };
  const after = came && came > now ? came : now;
  return ran ? timeAfter(when, ran, after) : nextTime(when, after);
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

const timesInWords = (times: Times) =>
  "at" in times
    ? `at ${listed.format(clockTimes(times))}`
    : `${everyInWords(times.every)}, ${times.from} to ${times.to}`;

const onceDay = new Intl.DateTimeFormat("en-GB", {
  weekday: "short",
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});
/** Also while someone still chooses its day or its time. */
function onceInWords(at: string): string {
  const [day = "", time = ""] = at.split("T");
  const date = new Date(day);
  const parts = [
    ...(Number.isNaN(date.getTime()) ? [] : [`on ${onceDay.format(date).replace(",", "")}`]),
    ...(time === "" ? [] : [`at ${time}`]),
  ];
  return ["Once", ...(parts.length > 0 ? [parts.join(" ")] : [])].join(", ");
}

/**
 * Such as Weekdays at 08:30, Every hour, 08:00 to 18:00, Once, on Thu 7 Jan at 09:00, When a deal is
 * added, or When Mail · search_emails shows something new, every 15 minutes.
 */
export function whenInWords(when: When): string {
  if (when.on === "once") {
    return onceInWords(when.at);
  }
  if (when.on === "event") {
    return eventInWords(when);
  }
  if (when.on === "change") {
    return changeInWords(when);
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

/** The time zones of those that are times. */
export const zonesOf = (whens: Array<When>) => [
  ...new Set(whens.flatMap((when) => (isTimed(when) ? [when.timeZone] : []))),
];
/** With their time zone at the end, or at each time when they differ. `nameOf` is what a zone is called. */
export function whensInZones(whens: Array<When>, nameOf = (timeZone: string) => timeZone): string {
  const zones = zonesOf(whens);
  return zones.length > 1
    ? whens
        .map((when) =>
          [whenInWords(when), ...zonesOf([when]).map((zone) => nameOf(zone))].join(", "),
        )
        .join(" · ")
    : [whensInWords(whens), ...zones.map((zone) => nameOf(zone))].join(", ");
}

/** Whether something that happens or is new can start it, at any time. */
export const canStartAnytime = (whens: Array<When>) => whens.some((when) => !isTimed(when));

/** Such as Vienna time. */
export const zoneInWords = (timeZone: string) =>
  `${timeZone.slice(timeZone.lastIndexOf("/") + 1).replaceAll("_", " ")} time`;
