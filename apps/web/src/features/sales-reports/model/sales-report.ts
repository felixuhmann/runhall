import { daysOfMonth, formatMonthOf, writeDays } from "@company/shared";
import type { Currency, SalesReport } from "@company/shared";

/** Says that the last month is not over yet, such as “January has 5 days so far.” */
export function daysSoFar(months: SalesReport["months"], today: string): string | null {
  const last = months.at(-1);
  const isRunning = last && last.closed === writeDays(daysOfMonth(today.slice(0, 7)));
  const days = Number(today.slice(8));
  return isRunning && days < Number(last.closed.slice(-2))
    ? `${formatMonthOf(last.month).split(" ")[0] ?? ""} has ${days === 1 ? "1 day" : `${days} days`} so far.`
    : null;
}

const inUtc = (style: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en", { ...style, timeZone: "UTC" });
const month = inUtc({ month: "short" });
const monthOfYear = inUtc({ month: "short", year: "2-digit" });
/** Such as Jan, or Jan 27 where there is more than one January. */
export const formatMonthTick = (of: string, withYear: boolean) =>
  (withYear ? monthOfYear : month).format(new Date(`${of}-01`));

/** Such as €20K, from hundredths. */
export const formatMoneyTick = (hundredths: number, currency: Currency) =>
  new Intl.NumberFormat("en", {
    style: "currency",
    currency,
    notation: "compact",
    maximumSignificantDigits: 3,
  }).format(hundredths / 100);
