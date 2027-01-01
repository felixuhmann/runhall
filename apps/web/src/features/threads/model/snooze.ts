const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** This time of day in the browser's time zone, so many days after `now`. */
const at = (now: Date, days: number, hour: number) =>
  new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, hour);

export const tomorrowMorning = (now: Date) => at(now, 1, 9);

/** Until when a thread can be snoozed with one click, the soonest first. */
export function snoozeChoices(now: Date): Array<{ label: string; until: Date }> {
  const choices = [
    { label: "1 hour", until: new Date(now.getTime() + HOUR) },
    { label: "3 hours", until: new Date(now.getTime() + 3 * HOUR) },
    { label: "This evening", until: at(now, 0, 18) },
    { label: "Tomorrow", until: tomorrowMorning(now) },
    // Seven days ahead on a Monday. On a Sunday it is tomorrow, which is left as it is.
    { label: "Monday", until: at(now, (8 - now.getDay()) % 7 || 7, 9) },
  ];
  return choices
    .filter(
      ({ until }, index) =>
        until > now &&
        !choices.slice(0, index).some((other) => other.until.getTime() === until.getTime()),
    )
    .toSorted((one, other) => one.until.getTime() - other.until.getTime());
}

const time = new Intl.DateTimeFormat("en", { hour: "numeric", minute: "2-digit" });
const day = new Intl.DateTimeFormat("en", { weekday: "short", hour: "numeric", minute: "2-digit" });
const date = new Intl.DateTimeFormat("en", {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

/** Such as `5:30 PM` today, `Mon 9:00 AM` in the next days, and `Jan 12, 9:00 AM` after that. */
export function formatUntil(instant: string, now = new Date()): string {
  const until = new Date(instant);
  if (until < at(now, 1, 0)) {
    return time.format(until);
  }
  return (until < at(now, 7, 0) ? day : date).format(until);
}

/** How long that still is, in one short word such as `45m`, `3h` or `2d`. */
export function formatLeft(instant: string, now = Date.now()): string {
  const left = Date.parse(instant) - now;
  const minutes = Math.max(1, Math.ceil(left / MINUTE));
  if (minutes < 60) {
    return `${minutes}m`;
  }
  return left < DAY ? `${Math.round(left / HOUR)}h` : `${Math.round(left / DAY)}d`;
}

/** Why a thread cannot be snoozed until then. The moment of a field without a value is no time. */
export function whyNotUntil(until: Date, now: Date): string | undefined {
  if (Number.isNaN(until.getTime())) {
    return "Choose a day and a time.";
  }
  return until <= now ? "This time has passed. Choose a later one." : undefined;
}

/** The value of a field for a local date and time. */
export function toLocalInput(moment: Date): string {
  const shifted = new Date(moment.getTime() - moment.getTimezoneOffset() * MINUTE);
  return shifted.toISOString().slice(0, 16);
}
