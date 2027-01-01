import type { HarnessName, PlanLimits, PlanPeriod, PlanUsage, TokenCounts } from "@company/shared";
import { formatAxis, formatSum } from "@/features/usage/model/spending";

export type PlanMeasure = "cost" | "tokens";
type Row = PlanUsage["rows"][number];
type Plan = PlanUsage["plans"][number];
type LimitWindow = PlanLimits["windows"][number];

const HOUR = 60;
const DAY = 24 * HOUR;
const MINUTE_MS = 60_000;

export const periods: Record<PlanPeriod, string> = {
  "24h": "the last 24 hours",
  "7d": "the last 7 days",
  "30d": "the last 30 days",
  "90d": "the last 90 days",
};

/** Always in this order, so that a plan keeps its place and its color. */
const order: Array<HarnessName> = ["claude", "codex", "scripted"];

/** What some work used, and what it would cost through the API. */
export interface Used {
  cost: number;
  tokens: number;
  /** Of these tokens, those of models that have no known price. */
  tokensWithoutPrice: number;
}

const tokensOf = ({ input, cacheRead, cacheWrite, cacheWriteHour, output }: TokenCounts) =>
  input + cacheRead + cacheWrite + cacheWriteHour + output;

function add(rows: Array<Row>): Used {
  const used = { cost: 0, tokens: 0, tokensWithoutPrice: 0 };
  for (const row of rows) {
    const tokens = tokensOf(row);
    used.tokens += tokens;
    used.cost += row.cost ?? 0;
    used.tokensWithoutPrice += row.cost === null ? tokens : 0;
  }
  return used;
}

const sumOf = (rows: Array<Row>, pick: (row: Row) => number) =>
  rows.reduce((sum, row) => sum + pick(row), 0);

/** What the screen shows of a period: the whole, and the same by plan, by model and by day or hour. */
export function overviewOf({ starts, rows }: Pick<PlanUsage, "starts" | "rows">) {
  const all = add(rows);
  const harnesses = order.filter((harness) => rows.some((row) => row.harness === harness));
  const priced = rows.filter(({ cost }) => cost !== null);
  return {
    all,
    plans: harnesses.map((harness) => ({
      harness,
      used: add(rows.filter((row) => row.harness === harness)),
    })),
    models: harnesses.flatMap((harness) => {
      const its = rows.filter((row) => row.harness === harness);
      return [...new Set(its.map(({ model }) => model))].map((model) => ({
        harness,
        model,
        used: add(its.filter((row) => row.model === model)),
      }));
    }),
    bars: starts.map((start) => {
      const its = rows.filter((row) => row.start === start);
      return {
        start,
        all: add(its),
        plans: harnesses.map((harness) => ({
          harness,
          used: add(its.filter((row) => row.harness === harness)),
        })),
      };
    }),
    cached: sumOf(rows, (row) => row.cacheRead),
    written: sumOf(rows, (row) => row.cacheWrite + row.cacheWriteHour),
    uncached: sumOf(rows, (row) => row.input + row.cacheWrite + row.cacheWriteHour),
    output: sumOf(rows, (row) => row.output),
    /** Null when no price is known. */
    saved: priced.length > 0 ? sumOf(priced, (row) => row.saved ?? 0) : null,
  };
}
export type PlanOverview = ReturnType<typeof overviewOf>;

export const amountOf = (measure: PlanMeasure, { cost, tokens }: Used) =>
  measure === "cost" ? cost : tokens;

export const formatTokenCount = (tokens: number) =>
  `${formatAxis("tokens", tokens)} ${tokens === 1 ? "token" : "tokens"}`;

/** Never $0 for work that has no known price. */
export function formatUsed(measure: PlanMeasure, used: Used): string {
  if (measure === "tokens") {
    return formatAxis("tokens", used.tokens);
  }
  return used.tokens > 0 && used.tokens === used.tokensWithoutPrice
    ? "No known price"
    : formatSum("usd", used.cost);
}

/** Null when a sum has every price, and when it has none, which `formatUsed` says. */
export const missingPrice = ({ tokens, tokensWithoutPrice }: Used): string | null =>
  tokensWithoutPrice > 0 && tokensWithoutPrice < tokens
    ? `Without ${formatTokenCount(tokensWithoutPrice)} that have no known price`
    : null;

const percent = new Intl.NumberFormat("en", { style: "percent", maximumFractionDigits: 0 });
/** Null when there is nothing to have a share of. */
export function formatShare(part: number, whole: number): string | null {
  if (whole <= 0) {
    return null;
  }
  const share = part / whole;
  return share > 0 && share < 0.01 ? "<1%" : percent.format(share);
}

const day = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", timeZone: "UTC" });
const hour = new Intl.DateTimeFormat("en", {
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  timeZone: "UTC",
});
/** Below a bar: such as Dec 28, or 14:00 for an hour. */
export const formatBar = (start: string, isHour: boolean) =>
  (isHour ? hour : day).format(new Date(start));
/** On its own, where an hour needs its day. */
export const formatStart = (start: string, isHour: boolean) =>
  isHour ? `${formatBar(start, false)}, ${formatBar(start, true)}` : formatBar(start, false);

/** Such as 3d 4h, 2h 10m or 5m. */
function formatLeft(milliseconds: number): string {
  const minutes = Math.max(1, Math.round(milliseconds / MINUTE_MS));
  const parts: Array<[number, string]> =
    minutes >= DAY
      ? [
          [Math.floor(minutes / DAY), "d"],
          [Math.floor((minutes % DAY) / HOUR), "h"],
        ]
      : [
          [Math.floor(minutes / HOUR), "h"],
          [minutes % HOUR, "m"],
        ];
  return parts.flatMap(([count, unit]) => (count > 0 ? [`${count}${unit}`] : [])).join(" ");
}

const clock = new Intl.DateTimeFormat("en", {
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const date = new Intl.DateTimeFormat("en", { month: "short", day: "numeric" });
/** In the time zone of the person: at 16:40, or on Jan 3 at 16:40 when that is not today. */
function formatResetAt(reset: number, now: number): string {
  // A plan can say that it resets a moment before a full minute.
  const at = Math.round(reset / MINUTE_MS) * MINUTE_MS;
  const day = date.format(at);
  return `${day === date.format(now) ? "" : `on ${day} `}at ${clock.format(at)}`;
}

/** How far from even spending still counts as even, in percent of the whole. */
const EVEN = 5;

/** `ahead` is how much more than evenly is used, in percent of the whole. */
function paceOf(ahead: number) {
  if (ahead > EVEN) {
    return "Faster than even";
  }
  return ahead < -EVEN ? "Slower than even" : "Even";
}

/**
 * What is left of a limit now, in percent, and where that would be if it were spent evenly. Null once it
 * has reset, because nobody has read it since.
 */
export function limitLeft({ used, minutes, resetsAt }: LimitWindow, now: number) {
  const left = Math.max(0, Math.round(100 - used));
  if (resetsAt === null) {
    return { left, even: null, text: "Nobody says when it resets" };
  }
  const reset = Date.parse(resetsAt);
  const remaining = reset - now;
  if (remaining <= 0) {
    return null;
  }
  const resets = `Resets in ${formatLeft(remaining)}, ${formatResetAt(reset, now)}`;
  if (minutes === null) {
    return { left, even: null, text: resets };
  }
  const even = Math.min(100, (100 * remaining) / (minutes * MINUTE_MS));
  const ahead = used - (100 - even);
  return { left, even, text: `${resets} · ${paceOf(ahead)}` };
}

/** One entry for each plan, with every computer that says something about it. The one to show comes first. */
export function limitsByPlan(plans: Array<Plan>) {
  const readAt = ({ limits }: Plan) => (limits ? Date.parse(limits.readAt) : 0);
  return order.flatMap((harness) => {
    const readings = plans
      .filter((plan) => plan.harness === harness)
      .toSorted(
        (one, other) =>
          Number(other.limits !== null) - Number(one.limits !== null) ||
          Number(other.device.isOnline) - Number(one.device.isOnline) ||
          readAt(other) - readAt(one),
      );
    return readings.length > 0 ? [{ harness, readings }] : [];
  });
}
