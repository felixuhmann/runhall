import { describe, expect, it } from "vite-plus/test";
import type { DealSummary } from "./deal-contracts.ts";
import { dealsInOrder, noDealFilter } from "./deal-filter.ts";
import type { DealFilter } from "./deal-filter.ts";
import { COUNTED, FORTY, YEAR_2026 } from "./forty-deals.ts";
import { todayIn } from "./issue-filter.ts";
import { daysInWords, daysOf, monthAfter, period, periodInWords } from "./period.ts";
import type { Period } from "./period.ts";
import { salesReport } from "./sales-report.ts";

const today = "2027-01-05";
const owners = { Jay: { userId: "jay", name: "Jay" }, Mira: { userId: "mira", name: "Mira" } };
const deal = (name: string, values: Partial<DealSummary> = {}): DealSummary => ({
  id: name,
  name,
  company: { id: "northstar", name: "Northstar" },
  stage: { id: "lead", name: "Lead" },
  owner: null,
  once: null,
  monthly: null,
  closesOn: null,
  state: "open",
  closedOn: null,
  lostReason: null,
  lostNote: null,
  startsOn: null,
  endsOn: null,
  project: null,
  renews: null,
  renewal: null,
  willRenew: true,
  addedOn: "2026-12-01",
  source: null,
  sentBy: null,
  mainContact: null,
  labels: [],
  lastContact: null,
  fields: {},
  ...values,
});
const cents = (amount: number | null) => (amount === null ? null : Math.round(amount * 100));
const forty = FORTY.map((it) =>
  deal(it.name, {
    owner: it.owner && owners[it.owner],
    source: it.source,
    once: cents(it.once),
    monthly: cents(it.monthly),
    addedOn: it.addedOn,
    state: it.closedOn === undefined ? "open" : it.lost ? "lost" : "won",
    closedOn: it.closedOn ?? null,
    lostReason: it.lost ?? null,
    renews: it.renews === undefined ? null : { id: it.renews, name: it.renews },
    closesOn: typeof it.closesIn === "number" ? `${monthAfter(today, it.closesIn)}-28` : null,
  }),
);
const reportOf = (
  deals: Array<DealSummary>,
  of: Period = YEAR_2026,
  owner: DealFilter["owner"] = [],
) => salesReport(deals, { period: of, owner }, { me: "jay", today });
const listed = (filter: Partial<DealFilter>, of = forty) =>
  dealsInOrder(of, [{ ...noDealFilter, ...filter }], "name", {
    me: "jay",
    today,
    followUps: new Map(),
  });

describe("forty deals", () => {
  it("give every number that was counted by hand", () => {
    expect(forty).toHaveLength(40);
    const { everyone } = COUNTED;
    const report = reportOf(forty);
    expect(report).toMatchObject({
      won: { deals: everyone.won.deals, once: 20_925_050 },
      wonMonthly: { deals: everyone.wonMonthly.deals, monthly: 498_000 },
      lost: everyone.lost,
      share: everyone.share,
      daysToWin: everyone.daysToWin,
      open: { deals: 8, once: 15_400_000, monthly: 265_000 },
    });
    expect(report.months.map(({ deals, once }) => [deals, once / 100])).toEqual(everyone.months);
    expect(report.months.map(({ month }) => month).slice(0, 2)).toEqual(["2026-01", "2026-02"]);
    expect(
      report.open.months.map(({ closes, deals, once, monthly }) => [
        closes,
        deals,
        once / 100,
        monthly / 100,
      ]),
    ).toEqual([
      ["earlier", 2, 25_500, 200],
      ["2027-01-01..2027-01-31", 2, 56_500, 1800],
      ["2027-02-01..2027-02-28", 2, 60_000, 650],
      ["none", 2, 12_000, 0],
    ]);
    expect(report.sources.map((it) => [it.source, it.won, it.closed])).toEqual(everyone.sources);
    expect(report.reasons.map((it) => [it.reason, it.deals])).toEqual(everyone.reasons);
  });

  it("count for one owner, also where someone else won the deal before a renewal", () => {
    const { jay } = COUNTED;
    const report = reportOf(forty, YEAR_2026, ["me"]);
    expect(report).toMatchObject({
      won: { deals: jay.won.deals, once: 5_975_000 },
      wonMonthly: { deals: jay.wonMonthly.deals, monthly: 78_000 },
      lost: jay.lost,
      share: jay.share,
      daysToWin: jay.daysToWin,
      open: { deals: 4, once: 13_950_000, monthly: 65_000 },
    });
    expect(report.reasons.map((it) => [it.reason, it.deals])).toEqual(jay.reasons);
    expect(reportOf(forty, YEAR_2026, ["none"])).toMatchObject({ won: { deals: 1 }, lost: 2 });
  });

  it("stand in the lists that the numbers lead to", () => {
    const report = reportOf(forty);
    const closed: Array<Period> = [YEAR_2026];
    expect(listed({ closed, state: ["won"] })).toHaveLength(14);
    expect(listed({ closed })).toHaveLength(30);
    for (const { closed: days, deals } of report.months) {
      expect(listed({ closed: [days], state: ["won"] })).toHaveLength(deals);
    }
    for (const { closes, deals } of report.open.months) {
      expect(listed({ closes: [closes] })).toHaveLength(deals);
    }
    for (const { source, won, closed: all } of report.sources) {
      expect(listed({ closed, source: [source ?? "none"] })).toHaveLength(all);
      expect(listed({ closed, source: [source ?? "none"], state: ["won"] })).toHaveLength(won);
    }
    for (const { reason, deals } of report.reasons) {
      expect(listed({ closed, lostReason: [reason] })).toHaveLength(deals);
    }
  });
});

describe("a report", () => {
  const won = (closedOn: string, values: Partial<DealSummary> = {}) =>
    deal(`Won ${closedOn}`, { state: "won", closedOn, addedOn: closedOn, ...values });
  const lost = deal("Lost", { state: "lost", closedOn: "2026-12-31", lostReason: "price" });

  it("counts the first and the last day of its period, and no other", () => {
    const deals = ["2026-09-30", "2026-10-01", "2026-12-31", "2027-01-01"].map((on) => won(on));
    expect(reportOf(deals, "last_quarter").won.deals).toBe(2);
    expect(reportOf(deals, "month").won.deals).toBe(1);
    expect(reportOf(deals, "2026-12-31..2026-12-31").won.deals).toBe(1);
  });

  it("takes the day of the workspace", () => {
    const now = new Date("2027-01-31T23:30:00Z");
    const deals = [won("2027-01-31"), won("2027-02-01")];
    const thisMonth = (timeZone: string) =>
      salesReport(
        deals,
        { period: "month", owner: [] },
        { me: null, today: todayIn(timeZone, now) },
      ).months;
    expect(thisMonth("UTC")).toMatchObject([{ month: "2027-01", deals: 1 }]);
    expect(thisMonth("Europe/Vienna")).toMatchObject([{ month: "2027-02", deals: 1 }]);
  });

  it("has no share and no days without a closed deal, and 0 % with only lost ones", () => {
    expect(reportOf([deal("Open")])).toMatchObject({ share: null, daysToWin: null, lost: 0 });
    expect(reportOf([lost])).toMatchObject({ share: 0, daysToWin: null, lost: 1 });
  });

  it("knows no days of a deal that was added after it was won, and 0 of one won that day", () => {
    expect(reportOf([won("2026-03-10", { addedOn: "2026-04-01" })]).daysToWin).toBeNull();
    expect(reportOf([won("2026-03-10")]).daysToWin).toBe(0);
    const three = [won("2026-03-10"), won("2026-03-11", { addedOn: "2026-03-08" })];
    expect(reportOf(three).daysToWin).toBe(1.5);
  });

  it("counts a renewal with what it adds, and in full when the deal before it is gone", () => {
    const old = won("2025-05-01", { id: "old", monthly: 100_000 });
    const renewal = (monthly: number | null) =>
      won("2026-05-01", { monthly, once: 5000, renews: { id: "old", name: "Old" } });
    const added = (monthly: number | null, before = [old]) => {
      const { wonMonthly, won: all } = reportOf([...before, renewal(monthly)]);
      expect(all).toEqual({ deals: 1, once: 5000 });
      return [wonMonthly.deals, wonMonthly.monthly];
    };
    expect(added(130_000)).toEqual([1, 30_000]);
    expect(added(100_000)).toEqual([0, 0]);
    expect(added(80_000)).toEqual([0, 0]);
    expect(added(null)).toEqual([0, 0]);
    expect(added(130_000, [])).toEqual([1, 130_000]);
  });

  it("shows each month until today, and from the first deal when there are many", () => {
    const months = (of: Period, deals = [won("2024-11-03")]) =>
      reportOf(deals, of).months.map(({ month }) => month);
    expect(months("year")).toEqual(["2027-01"]);
    expect(months("twelve_months")).toHaveLength(12);
    expect(months("twelve_months").at(0)).toBe("2026-02");
    const long = months("0001-01-01..2027-12-31");
    expect([long.at(0), long.at(-1), long.length]).toEqual(["2024-11", "2027-01", 27]);
    expect(months("0001-01-01..2027-12-31", [])).toHaveLength(12);
    expect(months("2027-02-01..2027-03-31")).toEqual([]);
    expect(reportOf([won("2026-03-10")], "2026-03-05..2026-04-10").months).toMatchObject([
      { month: "2026-03", closed: "2026-03-05..2026-03-31", deals: 1 },
      { month: "2026-04", closed: "2026-04-01..2026-04-10", deals: 0 },
    ]);
  });

  it("shows open deals whatever the period, with those of past months on their own", () => {
    const deals = ["2026-12-31", "2027-01-01", "2027-01-31", "2027-02-01"].map((closesOn) =>
      deal(closesOn, { closesOn }),
    );
    for (const of of ["last_year", "month"] as const) {
      expect(reportOf(deals, of).open.months.map((it) => [it.closes, it.deals])).toEqual([
        ["earlier", 1],
        ["2027-01-01..2027-01-31", 2],
        ["2027-02-01..2027-02-28", 1],
      ]);
    }
  });
});

describe("a period", () => {
  it.each([
    ["month", "2027-01-01", "2027-01-31"],
    ["last_month", "2026-12-01", "2026-12-31"],
    ["quarter", "2027-01-01", "2027-03-31"],
    ["last_quarter", "2026-10-01", "2026-12-31"],
    ["year", "2027-01-01", "2027-12-31"],
    ["last_year", "2026-01-01", "2026-12-31"],
    ["twelve_months", "2026-02-01", "2027-01-31"],
  ] as const)("%s has these days", (of, from, to) => {
    expect(daysOf(of, today)).toEqual({ from, to });
  });

  it("follows the calendar in the middle and at the end of a year", () => {
    expect(daysOf("quarter", "2026-08-31")).toEqual({ from: "2026-07-01", to: "2026-09-30" });
    expect(daysOf("last_quarter", "2026-12-31")).toEqual({ from: "2026-07-01", to: "2026-09-30" });
    expect(daysOf("last_month", "2028-03-31")).toEqual({ from: "2028-02-01", to: "2028-02-29" });
  });

  it("is no text that names no days", () => {
    for (const text of [
      "week",
      "2026-01-01",
      "2026-02-01..2026-01-31",
      "2026-02-30..2026-03-01",
      "2026-01-01..2026-01-02..2026-01-03",
      "0000-01-01..2026-01-01",
    ]) {
      expect(period.safeParse(text).success).toBe(false);
    }
  });

  it("is called what people call it", () => {
    expect(periodInWords("last_quarter")).toBe("Last quarter");
    expect(periodInWords("2026-03-01..2026-03-31")).toBe("March 2026");
    expect(daysInWords({ from: "2026-03-01", to: "2026-04-30" })).toBe("1 Mar 2026 to 30 Apr 2026");
  });
});

it("asks for ended deals with a filter by when or why, and for open ones without", () => {
  expect(listed({})).toHaveLength(8);
  expect(listed({ lostReason: ["price"] })).toHaveLength(4);
  expect(listed({ closed: ["last_year"], owner: ["me"] })).toHaveLength(11);
  expect(listed({ closed: ["last_year"], state: ["open"] })).toHaveLength(0);
});
