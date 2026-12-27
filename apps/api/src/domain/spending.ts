import type { Usage } from "@company/shared";

/** The month of this moment and the 11 before it in UTC, oldest first, such as 2026-12. */
export const lastMonths = (now: Date): Array<string> =>
  Array.from({ length: 12 }, (_, index) =>
    new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11 + index))
      .toISOString()
      .slice(0, 7),
  );

/** Rounded like what counts for a budget, so that both show the same amount. */
export const totalOf = (rows: Array<Usage>): Usage => {
  const sum = (field: keyof Usage) => rows.reduce((total, row) => total + row[field], 0);
  return {
    cost: Number(sum("cost").toFixed(9)),
    tokensIn: sum("tokensIn"),
    tokensOut: sum("tokensOut"),
    tokensWithoutPrice: sum("tokensWithoutPrice"),
  };
};

/** One entry for each key, with its first row and the total of all. */
export const totalsBy = <Row extends Usage>(rows: Array<Row>, keyOf: (row: Row) => string | null) =>
  [...Map.groupBy(rows, keyOf).values()].flatMap((group) =>
    group.slice(0, 1).map((first) => ({ first, usage: totalOf(group) })),
  );

/** The highest cost first, and without one the most tokens. */
export const byUse = <Entry extends { usage: Usage }>(entries: Array<Entry>): Array<Entry> =>
  entries.toSorted(
    ({ usage: one }, { usage: other }) =>
      other.cost - one.cost || other.tokensIn + other.tokensOut - (one.tokensIn + one.tokensOut),
  );
