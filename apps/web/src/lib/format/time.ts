const dayAndMonth = { day: "numeric", timeZone: "UTC" } as const;
const short = new Intl.DateTimeFormat("en-GB", { ...dayAndMonth, month: "short" });
const long = new Intl.DateTimeFormat("en-GB", { ...dayAndMonth, month: "long" });
const withYear = new Intl.DateTimeFormat("en-GB", {
  ...dayAndMonth,
  month: "short",
  year: "numeric",
});

/** Such as 5 Jan, or 5 January when `isLong`. Another year than this one is named. */
export function formatDay(day: string, isLong = false, now = new Date()): string {
  const isThisYear = day.startsWith(`${now.getFullYear()}-`);
  const thisYear = isLong ? long : short;
  return (isThisYear ? thisYear : withYear).format(new Date(day));
}

const when = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" });

export function formatInstant(instant: string): string {
  return when.format(new Date(instant));
}

/** Such as 1:23, in minutes and seconds. */
export function formatClock(milliseconds: number): string {
  const seconds = Math.floor(milliseconds / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

const nearDays = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
const farDay = new Intl.DateTimeFormat("en-GB", {
  weekday: "short",
  day: "numeric",
  month: "short",
});
const dayTime = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" });
const dateOf = (at: Date) => Date.UTC(at.getFullYear(), at.getMonth(), at.getDate());

/** Within a sentence, such as “today, 08:30” or “Fri 1 Jan, 16:00”. */
export function formatDayWithin(instant: string, now = new Date()): string {
  const at = new Date(instant);
  const ahead = (dateOf(at) - dateOf(now)) / DAY;
  const day =
    Math.abs(ahead) <= 1 ? nearDays.format(ahead, "day") : farDay.format(at).replace(",", "");
  return `${day}, ${dayTime.format(at)}`;
}

/** Such as “Today, 08:30” or “Fri 1 Jan, 16:00”. */
export function formatDayAndTime(instant: string, now?: Date): string {
  const day = formatDayWithin(instant, now);
  return `${day.slice(0, 1).toUpperCase()}${day.slice(1)}`;
}

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const units = [
  ["year", 365 * DAY],
  ["month", 30 * DAY],
  ["week", 7 * DAY],
  ["day", DAY],
  ["hour", 60 * MINUTE],
  ["minute", MINUTE],
] as const;
const ago = new Intl.RelativeTimeFormat("en");

export function formatAgo(instant: string, now = Date.now()): string {
  const passed = now - Date.parse(instant);
  const [unit, length] = units.find(([, size]) => passed >= size) ?? [];
  return unit ? ago.format(-Math.floor(passed / length), unit) : "just now";
}

/** The same in one short word, such as `now`, `5m`, `3h` or `2d`. */
export function formatAge(instant: string, now: number): string {
  const passed = now - Date.parse(instant);
  if (passed < MINUTE) {
    return "now";
  }
  if (passed < 60 * MINUTE) {
    return `${Math.floor(passed / MINUTE)}m`;
  }
  return passed < DAY ? `${Math.floor(passed / (60 * MINUTE))}h` : `${Math.floor(passed / DAY)}d`;
}
