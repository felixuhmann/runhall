import { expect, it } from "vite-plus/test";
import { matchingIssues } from "./arrangement.ts";
import { issue } from "./issues.fixtures.ts";

it("finds an issue by its key or its title, and first the one that is named", () => {
  const all = [issue(12), issue(2, { title: "Pay for 12 seats" }), issue(1)];
  const numbers = (text: string) => matchingIssues(all, "FOR", text).map(({ number }) => number);
  expect(numbers(" SEATS ")).toEqual([2]);
  expect(numbers("for-1")).toEqual([1, 12]);
  expect(numbers("1")).toEqual([1, 12, 2]);
  expect(numbers("")).toEqual([12, 2, 1]);
  expect(numbers("rent")).toEqual([]);
});
