import { lostReason } from "./closing-contracts.ts";
import type { LostReason } from "./closing-contracts.ts";
import { isOwned } from "./customer-filter.ts";
import type { DealSummary } from "./deal-contracts.ts";
import { sumOfDeals } from "./deal-filter.ts";
import type { DealFilter } from "./deal-filter.ts";
import { daysOf, daysOfMonth, isWithinDays, monthAfter, monthsIn, writeDays } from "./period.ts";
import type { Days, Period } from "./period.ts";
import { dealSource } from "./sales-activity-contracts.ts";
import type { DealSource } from "./sales-activity-contracts.ts";

interface Worth {
  deals: number;
  /** In hundredths, as those of deals. */
  once: number;
  monthly: number;
}
/** Deals count by the day they were won or lost, with the values they have now. */
export interface SalesReport {
  days: Days;
  won: Pick<Worth, "deals" | "once">;
  /** New money each month, and how many of the won deals bring some. */
  wonMonthly: Pick<Worth, "deals" | "monthly">;
  lost: number;
  /** In percent, or null when none was won or lost. */
  share: number | null;
  /** From the day someone added a deal. Half were won in fewer. Null when nobody knows of any. */
  daysToWin: number | null;
  /** All of the period until today, the oldest first. `closed` are the days of it that count. */
  months: Array<Pick<Worth, "deals" | "once"> & { month: string; closed: string }>;
  /** Those that are open now, whatever the period. */
  open: Worth & {
    /** By the month someone expects, late ones first. `closes` finds the same deals in a list. */
    months: Array<Worth & { closes: DealFilter["closes"][number] }>;
  };
  /** Of what was won or lost, by how many were won. */
  sources: Array<{ source: DealSource | null; won: number; closed: number }>;
  reasons: Array<{ reason: LostReason; deals: number }>;
}

/** Those without one last. */
const byClosingDay = (one: DealSummary, other: DealSummary) =>
  (one.closesOn ?? "none") < (other.closesOn ?? "none") ? -1 : 1;
const isWon = ({ state }: DealSummary) => state === "won";
const worthOf = (deals: Array<DealSummary>): Worth => ({
  deals: deals.length,
  ...sumOfDeals(deals),
});

function middleOf(numbers: Array<number>): number | null {
  const inOrder = numbers.toSorted((one, other) => one - other);
  const half = inOrder.length / 2;
  const [low, high] = [inOrder[Math.ceil(half) - 1], inOrder[Math.floor(half)]];
  return low === undefined || high === undefined ? null : (low + high) / 2;
}
const daysBetween = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / 86_400_000;

/** Until today. More than a year begins with the first deal that was won. */
function monthsOf({ from, to }: Days, won: Array<DealSummary>, today: string) {
  const last = to < today ? to : today;
  const start = [`${monthAfter(last, -11)}-01`, ...won.flatMap(({ closedOn }) => closedOn ?? [])]
    .toSorted()
    .at(0);
  return monthsIn({ from: start === undefined || start < from ? from : start, to: last });
}

/** `deals` are all that are not in Trash, because a renewal is compared with the deal before it. */
export function salesReport(
  deals: Array<DealSummary>,
  { period, owner }: { period: Period; owner: DealFilter["owner"] },
  { me, today }: { me: string | null; today: string },
): SalesReport {
  const days = daysOf(period, today);
  const monthlyBefore = new Map(deals.map(({ id, monthly }) => [id, monthly ?? 0]));
  const own = deals.filter((deal) => isOwned(owner, deal.owner, me));
  const closed = own.filter(({ closedOn }) => isWithinDays(closedOn, days));
  const won = closed.filter(isWon);
  const lost = closed.filter(({ state }) => state === "lost");
  const open = own.filter(({ state }) => state === "open");

  const added = won.flatMap(({ monthly, renews }) => {
    const more = (monthly ?? 0) - (renews ? (monthlyBefore.get(renews.id) ?? 0) : 0);
    return more > 0 ? [more] : [];
  });
  const months = monthsOf(days, won, today).map((month) => {
    const { from, to } = daysOfMonth(month);
    const counted = {
      from: from < days.from ? days.from : from,
      to: to > days.to ? days.to : to,
    };
    const { once, deals: count } = worthOf(
      won.filter(({ closedOn }) => isWithinDays(closedOn, counted)),
    );
    return { month, closed: writeDays(counted), deals: count, once };
  });

  const thisMonth = daysOf("month", today).from;
  const expected = open.toSorted(byClosingDay).map((deal) => ({
    deal,
    closes:
      deal.closesOn === null
        ? "none"
        : deal.closesOn < thisMonth
          ? "earlier"
          : writeDays(daysOfMonth(deal.closesOn.slice(0, 7))),
  }));
  return {
    days,
    won: { deals: won.length, once: sumOfDeals(won).once },
    wonMonthly: {
      deals: added.length,
      monthly: added.reduce((sum, amount) => sum + amount, 0),
    },
    lost: lost.length,
    share: closed.length === 0 ? null : Math.round((100 * won.length) / closed.length),
    daysToWin: middleOf(
      won.flatMap(({ addedOn, closedOn }) =>
        closedOn === null || closedOn < addedOn ? [] : daysBetween(addedOn, closedOn),
      ),
    ),
    months,
    open: {
      ...worthOf(open),
      months: [...new Set(expected.map(({ closes }) => closes))].map((closes) => ({
        closes,
        ...worthOf(expected.flatMap((it) => (it.closes === closes ? [it.deal] : []))),
      })),
    },
    sources: [...dealSource.options, null]
      .flatMap((source) => {
        const those = closed.filter((deal) => deal.source === source);
        return those.length > 0
          ? [{ source, won: those.filter(isWon).length, closed: those.length }]
          : [];
      })
      .toSorted((one, other) => other.won - one.won || other.closed - one.closed),
    reasons: lostReason.options
      .flatMap((reason) => {
        const count = lost.filter((deal) => deal.lostReason === reason).length;
        return count > 0 ? [{ reason, deals: count }] : [];
      })
      .toSorted((one, other) => other.deals - one.deals),
  };
}
