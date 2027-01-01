import { expect, it } from "vite-plus/test";
import { NOTHING_FOUND, bestMatch, namesIssue } from "./results.ts";

const all = {
  pages: [{ id: "page" }, { id: "another page" }],
  issues: [{ id: "issue", isExact: false }],
  projects: [{ id: "project" }],
  objectives: [{ id: "objective" }],
  companies: [{ id: "company" }],
  contacts: [{ id: "contact" }],
  deals: [{ id: "deal" }],
  routines: [{ id: "routine" }],
  threads: [{ id: "thread" }],
};

it.each([
  ["pages", "page"],
  ["issues", "issue"],
  ["projects", "project"],
  ["objectives", "objective"],
  ["companies", "company"],
  ["contacts", "contact"],
  ["deals", "deal"],
  ["routines", "routine"],
  ["threads", "thread"],
] as const)("opens the first of %s if nothing stands before them", (list, id) => {
  const names = Object.keys(all);
  const before = names.slice(0, names.indexOf(list)).map((name) => [name, []]);
  expect(bestMatch({ ...all, ...Object.fromEntries(before) })).toBe(id);
});

it("opens nothing while nothing is found", () => {
  expect(bestMatch(NOTHING_FOUND)).toBeUndefined();
  expect(namesIssue(NOTHING_FOUND)).toBe(false);
});

it("opens the issue that someone named before a page", () => {
  const named = { ...all, issues: [{ id: "issue", isExact: true }] };
  expect([namesIssue(all), namesIssue(named)]).toEqual([false, true]);
  expect(bestMatch(named)).toBe("issue");
});
