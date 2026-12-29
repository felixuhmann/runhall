import type { PlanLimits, PlanUsage } from "@company/shared";
import { describe, expect, it, vi } from "vite-plus/test";
import {
  formatShare,
  formatStart,
  formatUsed,
  limitLeft,
  limitsByPlan,
  missingPrice,
  overviewOf,
} from "./plan-usage.ts";

// Nepal is 5:45 ahead of UTC, so a time that is not of the person shows.
vi.hoisted(() => {
  process.env.TZ = "Asia/Kathmandu";
});

const none = { input: 0, cacheRead: 0, cacheWrite: 0, cacheWriteHour: 0, output: 0 };
const [first, second] = ["2026-12-28T00:00:00.000Z", "2026-12-29T00:00:00.000Z"] as const;
const row = (of: Partial<PlanUsage["rows"][number]>): PlanUsage["rows"][number] => ({
  ...none,
  start: second,
  harness: "claude",
  model: "claude-opus-5-6",
  cost: 0,
  saved: 0,
  ...of,
});

it("adds up a period by plan, by model and by day", () => {
  const rows = [
    row({ start: first, input: 10, cacheRead: 70, cacheWrite: 5, cost: 2, saved: 1 }),
    row({ harness: "codex", model: "gpt-6.3-astra", cacheWriteHour: 5, output: 10, cost: 1 }),
    row({ harness: "codex", model: "new", input: 1_200_000, cost: null, saved: null }),
    row({ output: 5, cost: 3, saved: 1 }),
  ];
  const { all, plans, models, bars, ...totals } = overviewOf({ starts: [first, second], rows });
  expect(all).toEqual({ cost: 6, tokens: 1_200_105, tokensWithoutPrice: 1_200_000 });
  expect([formatUsed("cost", all), missingPrice(all)]).toEqual([
    "$6.00",
    "Without 1.2M tokens that have no known price",
  ]);
  expect(plans.map(({ harness, used }) => [harness, used.cost, used.tokens])).toEqual([
    ["claude", 5, 90],
    ["codex", 1, 1_200_015],
  ]);
  expect(models.map(({ model, used }) => [model, formatUsed("cost", used), missingPrice(used)]))
    // Never $0 for a model without a price.
    .toEqual([
      ["claude-opus-5-6", "$5.00", null],
      ["gpt-6.3-astra", "$1.00", null],
      ["new", "No known price", null],
    ]);
  expect(bars.map((bar) => [bar.all.cost, ...bar.plans.map(({ used }) => used.cost)])).toEqual([
    [2, 2, 0],
    [4, 3, 1],
  ]);
  expect(totals).toEqual({ cached: 70, written: 10, uncached: 1_200_020, output: 15, saved: 2 });
});

it("writes days and hours in UTC, and shares", () => {
  expect(formatStart(second, false)).toBe("Dec 29");
  expect(formatStart("2026-12-28T23:00:00.000Z", true)).toBe("Dec 28, 23:00");
  expect([formatShare(1, 4), formatShare(1, 400), formatShare(0, 4), formatShare(0, 0)]).toEqual([
    "25%",
    "<1%",
    "0%",
    null,
  ]);
});

describe("what is left of a limit", () => {
  const now = Date.parse("2026-12-29T10:00:00.000Z");
  const session = {
    label: "Session",
    minutes: 300,
    used: 38,
    resetsAt: "2026-12-29T12:10:00.000Z",
  };

  it.each([
    [session, "Resets in 2h 10m, at 17:55 · Slower than even"],
    [{ ...session, used: 55 }, "Resets in 2h 10m, at 17:55 · Even"],
    [{ ...session, used: 80 }, "Resets in 2h 10m, at 17:55 · Faster than even"],
    [
      { ...session, resetsAt: "2026-12-29T10:00:59.900Z", used: 99 },
      "Resets in 1m, at 15:46 · Even",
    ],
    [
      { ...session, minutes: 10_080, resetsAt: "2027-01-01T14:00:00.000Z" },
      "Resets in 3d 4h, on Jan 1 at 19:45 · Slower than even",
    ],
    [{ ...session, minutes: null }, "Resets in 2h 10m, at 17:55"],
    [{ ...session, resetsAt: null }, "Nobody says when it resets"],
  ])("says how it goes for %o", (window, text) => {
    expect(limitLeft(window, now)?.text).toBe(text);
  });

  it("marks where even spending would be, and never goes below nothing", () => {
    expect(limitLeft(session, now)).toMatchObject({ left: 62 });
    expect(limitLeft(session, now)?.even).toBeCloseTo(43.3, 1);
    expect(limitLeft({ ...session, used: 104 }, now)?.left).toBe(0);
  });

  it("says nothing about a window that has reset since", () => {
    expect(limitLeft({ ...session, resetsAt: "2026-12-29T09:59:00.000Z" }, now)).toBeNull();
  });
});

const limitsAt = (hour: number) => ({ readAt: `2026-12-29T0${hour}:00:00.000Z`, windows: [] });
const on = (name: string, isOnline: boolean, limits: PlanLimits | null) => ({
  harness: "claude" as const,
  plan: "Max",
  limits,
  device: { id: name, name, isOnline, isReading: false },
});

it("gives one entry for a plan that several computers use, the newest one online first", () => {
  const plans = [
    on("silent", true, null),
    on("off", false, limitsAt(9)),
    on("old", true, limitsAt(1)),
    on("new", true, limitsAt(2)),
  ];
  const [claude, ...others] = limitsByPlan(plans);
  expect(others).toEqual([]);
  expect(claude?.readings.map(({ device }) => device.name)).toEqual([
    "new",
    "old",
    "off",
    "silent",
  ]);
});
