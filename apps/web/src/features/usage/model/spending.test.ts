import { expect, it } from "vite-plus/test";
import {
  costOf,
  formatMonth,
  formatShortMonth,
  formatAxis,
  formatSum,
  isUsedUp,
  leftOf,
  peopleOf,
  readWhose,
  withoutPrice,
  writeWhose,
} from "./spending.ts";

const usage = { cost: 0, tokensIn: 0, tokensOut: 0, tokensWithoutPrice: 0 };

it("names a month as it is in UTC", () => {
  expect(formatMonth("2027-01")).toBe("January 2027");
  expect(formatShortMonth("2027-01")).toBe("Jan");
});

it.each([
  [0, "$0.00"],
  [0.000125, "$0.00013"],
  [0.5, "$0.50"],
  [17.999875, "$18.00"],
  [1234.5678, "$1,234.57"],
])("writes %d dollars as %s", (amount, text) => {
  expect(formatSum("usd", amount)).toBe(text);
});

it("never writes tokens without a price as $0", () => {
  const unpriced = { ...usage, tokensIn: 1000, tokensOut: 234, tokensWithoutPrice: 1234 };
  expect([costOf(usage), withoutPrice(usage)]).toEqual(["$0.00", null]);
  expect([costOf(unpriced), withoutPrice(unpriced)]).toEqual([
    null,
    "1,234 tokens without a price",
  ]);
  expect([costOf({ ...unpriced, cost: 2 }), withoutPrice({ ...unpriced, cost: 2 })]).toEqual([
    "$2.00",
    "1,234 tokens without a price",
  ]);
});

it("keeps whose spending it is in an address", () => {
  for (const whose of [
    { kind: "everyone" },
    { kind: "person", id: "a" },
    { kind: "role", id: "b" },
  ] as const) {
    expect(readWhose(writeWhose(whose))).toEqual(whose);
  }
  for (const other of ["", "person", "agent.a"]) {
    expect(readWhose(other)).toBeNull();
  }
});

it.each([
  [0, "$0"],
  [0.3, "$0.30"],
  [0.015, "$0.015"],
  [3, "$3"],
  [4.5, "$4.50"],
  [1234.5, "$1.23K"],
])("names %d dollars at the side of a chart", (amount, text) => {
  expect(formatAxis("usd", amount)).toBe(text);
});

it("shows everyone, one person or the people of a role", () => {
  const person = (id: string) => ({ id, name: id, isMember: true, usage, week: null });
  const people = [person("mira"), person("ana"), person("jay")];
  const roles = [{ id: "finance", name: "Finance", memberIds: ["ana", "jay"], usage }];
  const shown = (whose: Parameters<typeof peopleOf>[1]) =>
    peopleOf({ people, roles }, whose).map(({ id }) => id);
  expect(shown({ kind: "everyone" })).toEqual(["mira", "ana", "jay"]);
  expect(shown({ kind: "person", id: "ana" })).toEqual(["ana"]);
  expect(shown({ kind: "role", id: "finance" })).toEqual(["ana", "jay"]);
  expect(shown({ kind: "role", id: "removed" })).toEqual([]);
});

it("says what is left of a budget, and never less than nothing", () => {
  const budget = { unit: "usd" as const, amount: 20 };
  const used = (usd: number) => ({ budget, used: { usd, tokens: 500 } });
  expect(leftOf(used(4.5))).toBe("$15.50 of $20.00");
  expect(leftOf(used(25))).toBe("$0.00 of $20.00");
  expect(isUsedUp(used(19.99))).toBe(false);
  expect(isUsedUp(used(20))).toBe(true);
  expect(isUsedUp({ budget: { unit: "tokens", amount: 400 }, used: used(0).used })).toBe(true);
});
