import { describe, expect, it } from "vite-plus/test";
import { daysSoFar, formatMoneyTick, formatMonthTick } from "./sales-report.ts";

const month = (of: string, closed: string) => [{ month: of, closed, deals: 0, once: 0 }];

describe("the months of a report", () => {
  it("say how much of the last one there is", () => {
    const january = month("2027-01", "2027-01-01..2027-01-31");
    expect(daysSoFar(january, "2027-01-05")).toBe("January has 5 days so far.");
    expect(daysSoFar(january, "2027-01-01")).toBe("January has 1 day so far.");
    // The month is over, or the days that count are.
    expect(daysSoFar(january, "2027-01-31")).toBeNull();
    expect(daysSoFar(january, "2027-02-05")).toBeNull();
    expect(daysSoFar(month("2027-01", "2027-01-01..2027-01-05"), "2027-01-05")).toBeNull();
    // They began within it, so it does not have five of them.
    expect(daysSoFar(month("2027-01", "2027-01-04..2027-01-31"), "2027-01-05")).toBeNull();
    expect(daysSoFar([], "2027-01-05")).toBeNull();
  });

  it("have short names under the bars, with the year where one comes twice", () => {
    expect([formatMonthTick("2026-09", false), formatMonthTick("2026-09", true)]).toEqual([
      "Sep",
      "Sep 26",
    ]);
    expect([0, 2_000_000, 12_850_000].map((it) => formatMoneyTick(it, "EUR"))).toEqual([
      "€0",
      "€20K",
      "€129K",
    ]);
  });
});
