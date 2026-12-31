import { z } from "zod";
import { dayAfter } from "./issues/filter.ts";
import { day } from "./threads/conversation.ts";

/** Those that move on with the calendar. All of them are whole months. */
export const namedPeriod = z.enum([
  "month",
  "last_month",
  "quarter",
  "last_quarter",
  "year",
  "last_year",
  "twelve_months",
]);
export type NamedPeriod = z.infer<typeof namedPeriod>;
export const periodName: Record<NamedPeriod, string> = {
  month: "This month",
  last_month: "Last month",
  quarter: "This quarter",
  last_quarter: "Last quarter",
  year: "This year",
  last_year: "Last year",
  twelve_months: "Last 12 months",
};

/** The first and the last day, both included. */
export interface Days {
  from: string;
  to: string;
}
const readDays = (text: string): Days | null => {
  const [from, to, ...more] = text.split("..").map((part) => day.safeParse(part).data);
  return from && to && more.length === 0 && from <= to ? { from, to } : null;
};
/** Such as 2026-03-01..2026-03-31. */
export const dayRange = z
  .string()
  .regex(/^\d{4}-\d\d-\d\d\.\.\d{4}-\d\d-\d\d$/u)
  .refine((text) => readDays(text) !== null, "The last day cannot come before the first.");
export const writeDays = ({ from, to }: Days) => `${from}..${to}`;
export const period = z.union([namedPeriod, dayRange]);
export type Period = z.infer<typeof period>;

/** The month so many months after that of a day, such as 2027-01. */
export const monthAfter = (from: string, months: number) => {
  const date = new Date(`${from.slice(0, 7)}-01`);
  date.setUTCMonth(date.getUTCMonth() + months);
  return date.toISOString().slice(0, 7);
};
export const daysOfMonth = (month: string): Days => ({
  from: `${month}-01`,
  to: dayAfter(`${monthAfter(month, 1)}-01`, -1),
});
export const monthsIn = ({ from, to }: Days): Array<string> => {
  const months = [];
  for (let month = from.slice(0, 7); month <= to.slice(0, 7); month = monthAfter(month, 1)) {
    months.push(month);
  }
  return months;
};

/** The first month, counted from the one of today, and how many. `at` is 0 in January. */
const MONTHS: Record<NamedPeriod, (at: number) => [first: number, count: number]> = {
  month: () => [0, 1],
  last_month: () => [-1, 1],
  quarter: (at) => [-(at % 3), 3],
  last_quarter: (at) => [-(at % 3) - 3, 3],
  year: (at) => [-at, 12],
  last_year: (at) => [-at - 12, 12],
  twelve_months: () => [-11, 12],
};
export function daysOf(of: Period, today: string): Days {
  const { data: name } = namedPeriod.safeParse(of);
  if (!name) {
    return readDays(of) ?? { from: today, to: today };
  }
  const [first, count] = MONTHS[name](Number(today.slice(5, 7)) - 1);
  return {
    from: daysOfMonth(monthAfter(today, first)).from,
    to: daysOfMonth(monthAfter(today, first + count - 1)).to,
  };
}
/** Never for null, which is no day. */
export const isWithinDays = (on: string | null, { from, to }: Days) =>
  on !== null && on >= from && on <= to;

const inUtc = (style: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-GB", { ...style, timeZone: "UTC" });
const monthAndYear = inUtc({ month: "long", year: "numeric" });
const dayMonthYear = inUtc({ day: "numeric", month: "short", year: "numeric" });
/** Such as March 2026. */
export const formatMonthOf = (month: string) => monthAndYear.format(new Date(`${month}-01`));
/** Such as March 2026, or 1 Mar 2026 to 5 Apr 2026. */
export function daysInWords({ from, to }: Days): string {
  const month = from.slice(0, 7);
  const whole = daysOfMonth(month);
  return whole.from === from && whole.to === to
    ? formatMonthOf(month)
    : [from, to].map((each) => dayMonthYear.format(new Date(each))).join(" to ");
}
export function periodInWords(of: Period): string {
  const { data: name } = namedPeriod.safeParse(of);
  const days = readDays(of);
  return name ? periodName[name] : days ? daysInWords(days) : of;
}
