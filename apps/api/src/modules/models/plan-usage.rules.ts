import type { PlanPeriod, TokenCounts, TurnUsage } from "@company/shared";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const bars = {
  "24h": { unit: "hour", size: HOUR, count: 24 },
  "7d": { unit: "day", size: DAY, count: 7 },
  "30d": { unit: "day", size: DAY, count: 30 },
  "90d": { unit: "day", size: DAY, count: 90 },
} as const;

/** When each bar of a chart begins in UTC, oldest first. The last one is under way. */
export function barsOf(period: PlanPeriod, now: Date) {
  const { unit, size, count } = bars[period];
  const last = Math.floor(now.getTime() / size) * size;
  const starts = Array.from({ length: count }, (_, at) => new Date(last - (count - 1 - at) * size));
  return { unit, starts, since: starts[0] ?? now };
}

const tokensOf = ({ input, cacheRead, cacheWrite, cacheWriteHour, output }: TokenCounts): number =>
  input + cacheRead + cacheWrite + cacheWriteHour + output;

export const totalOf = (models: TurnUsage) =>
  models.reduce((sum, model) => sum + tokensOf(model), 0);
