import type { DealSummary } from "@company/shared";
import { describe, expect, it } from "vite-plus/test";
import { readAmount, sumInWords, writeAmount } from "./amount.ts";

const deal = (once: number | null, monthly: number | null): DealSummary => ({
  id: "portal",
  name: "Customer portal",
  company: { id: "northstar", name: "Northstar" },
  stage: { id: "lead", name: "Lead" },
  owner: null,
  once,
  monthly,
  closesOn: null,
  source: null,
  sentBy: null,
  mainContact: null,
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
  labels: [],
  lastContact: null,
  fields: {},
});

describe("an amount", () => {
  it.each([
    ["1800", 180_000],
    ["1.800", 180_000],
    ["1,800.50", 180_050],
    ["1.800,5", 180_050],
    ["1 800 000", 180_000_000],
    ["€24,000", 2_400_000],
    ["CHF 1’800.05", undefined],
    ["1’800.05", 180_005],
    ["0", 0],
    [" ", null],
    ["12.34.56", undefined],
    ["1,80,000", undefined],
    ["-5", undefined],
    ["a lot", undefined],
  ])("%j is read as people write it", (text, hundredths) => {
    expect(readAmount(text)).toBe(hundredths);
  });

  it("is written so that it reads back as the same", () => {
    expect([180_000, 180_050, 5, null].map(writeAmount)).toEqual(["1800", "1800.50", "0.05", ""]);
    for (const hundredths of [180_000, 180_050, 5, 123_456_789]) {
      expect(readAmount(writeAmount(hundredths))).toBe(hundredths);
    }
  });
});

it("adds up once and each month apart", () => {
  expect(sumInWords([deal(2_400_000, 180_000), deal(50, null), deal(null, null)], "EUR")).toBe(
    "€24,000.50 once and €1,800 a month in 3 deals",
  );
  expect(sumInWords([deal(null, 100)], "USD")).toBe("$1 a month in 1 deal");
  expect(sumInWords([deal(null, null)], "EUR")).toBe("No value yet in 1 deal");
});
