import { expect, it } from "vite-plus/test";
import { byUse, lastMonths, totalOf, totalsBy } from "./spending.rules.ts";

const used = (cost: number, tokensIn = 0) => ({
  cost,
  tokensIn,
  tokensOut: 1,
  tokensWithoutPrice: 0,
});

it("lists 12 months in UTC, also over a new year and on a 31st", () => {
  const months = lastMonths(new Date("2026-12-31T23:59:59Z"));
  expect(months).toHaveLength(12);
  expect([months[0], months[1], months.at(-1)]).toEqual(["2026-01", "2026-02", "2026-12"]);
  const next = lastMonths(new Date("2027-01-01T00:00:00Z"));
  expect([next[0], next.at(-1)]).toEqual(["2026-02", "2027-01"]);
});

it("adds up rows of one key and puts the most expensive first", () => {
  const rows = [
    { of: "a", ...used(1, 5) },
    { of: null, ...used(0, 9) },
    { of: "b", ...used(0, 90) },
    { of: "a", ...used(2, 5) },
  ];
  const totals = byUse(totalsBy(rows, (row) => row.of));
  expect(totals.map(({ first, usage }) => [first.of, usage.cost, usage.tokensIn])).toEqual([
    ["a", 3, 10],
    ["b", 0, 90],
    [null, 0, 9],
  ]);
});

it("rounds a sum of dollars to nine decimals", () => {
  expect(totalOf([used(0.1), used(0.2)]).cost).toBe(0.3);
  expect(totalOf([used(0.0021), used(0.00025)]).cost).toBe(0.00235);
});
