import type { IssueList, IssueSummary } from "@company/shared";
import { describe, expect, it } from "vite-plus/test";
import {
  describeActivity,
  describeConflict,
  describeLeaving,
  formatDay,
  groupsIn,
  linkedIssue,
  mergeIssues,
  pastedIssue,
  placeIn,
  sinceOf,
} from "./issues.ts";

const issue = (number: number, rest: Partial<IssueSummary> = {}): IssueSummary => ({
  id: `id-${number}`,
  number,
  title: `Issue ${number}`,
  status: "todo",
  priority: "none",
  assignee: null,
  dueOn: null,
  ...rest,
});
const mira = { userId: "mira", name: "Mira" };
const answer = (rest: Partial<IssueList>): IssueList => ({
  cursor: "20",
  all: false,
  issuePrefix: "FOR",
  issues: [],
  gone: [],
  ...rest,
});

describe("the list", () => {
  const known = answer({ cursor: "10", all: true, issues: [issue(3), issue(2), issue(1)] });

  it("puts what changed in its place, adds what is new and drops what is gone", () => {
    const merged = mergeIssues(
      known,
      answer({
        issuePrefix: "FRM",
        issues: [issue(4), issue(2, { title: "New" })],
        gone: ["id-1", "id-9"],
      }),
    );
    expect(merged.issues.map(({ number, title }) => [number, title])).toEqual([
      [4, "Issue 4"],
      [3, "Issue 3"],
      [2, "New"],
    ]);
    expect(merged).toMatchObject({ cursor: "20", all: true, issuePrefix: "FRM", gone: [] });
  });

  it("does not change when the same rows come again", () => {
    const again = answer({ cursor: "10", issues: [issue(2)] });
    expect(mergeIssues(known, again)).toEqual(known);
  });

  it("starts anew without a list or after a day", () => {
    const now = Date.now();
    const HOUR = 60 * 60 * 1000;
    expect(sinceOf(undefined, now, now)).toBeNull();
    expect(sinceOf(known, now - 23 * HOUR, now)).toBe("10");
    expect(sinceOf(known, now - 24 * HOUR, now)).toBeNull();
    const all = answer({ all: true, issues: [issue(5)] });
    expect(mergeIssues(known, all)).toBe(all);
  });
});

describe("a view", () => {
  const issues = [
    issue(7, { status: "backlog", assignee: mira }),
    issue(6, { status: "done", assignee: mira }),
    issue(5, { status: "in_review" }),
    issue(4, { assignee: mira }),
    issue(3, { status: "in_progress" }),
    issue(2),
    issue(1, { status: "duplicate" }),
  ];
  const numbers = (view: Parameters<typeof groupsIn>[0]) =>
    groupsIn(view, issues, "mira").flatMap((group) => group.issues.map(({ number }) => number));

  it("holds its issues in groups, the newest first", () => {
    expect(numbers("active")).toEqual([5, 3, 4, 2]);
    expect(numbers("backlog")).toEqual([7]);
    expect(numbers("mine")).toEqual([4, 7]);
    expect(numbers("all")).toEqual([5, 3, 4, 2, 7, 6, 1]);
    expect(groupsIn("active", issues, "mira").map(({ status }) => status)).toEqual([
      "in_review",
      "in_progress",
      "todo",
    ]);
  });

  it("knows what stands before and after an issue, and when it is not there", () => {
    expect([5, 4, 2, 6].map((number) => placeIn("active", issues, "mira", number))).toEqual([
      { position: 1, count: 4, previous: undefined, next: 3 },
      { position: 3, count: 4, previous: 3, next: 2 },
      { position: 4, count: 4, previous: 4, next: undefined },
      null,
    ]);
  });

  it("counts what someone leaves behind", () => {
    expect(describeLeaving("Mira is", issues, "mira")).toBe(
      " Mira is assigned 2 open issues. They will have no assignee.",
    );
    expect(describeLeaving("You are", issues.slice(3), "mira")).toBe(
      " You are assigned 1 open issue. It will have no assignee.",
    );
    expect(describeLeaving("Sam is", issues, "sam")).toBe("");
  });
});

it("names the year of a day only when it is another one", () => {
  const now = new Date(2027, 5, 1);
  expect(formatDay("2027-01-05", false, now)).toBe("5 Jan");
  expect(formatDay("2027-01-05", true, now)).toBe("5 January");
  expect(formatDay("2028-01-05", true, now)).toBe("5 Jan 2028");
});

const line = (name: string) => ({
  by: { name, face: null },
  thread: null,
  at: "2027-01-05T09:00:00.000Z",
});

it("says what a property was, if it was anything", () => {
  const [ana, sam] = [
    { userId: "ana", name: "Ana" },
    { userId: "sam", name: "Sam" },
  ];
  const now = new Date().getFullYear();
  const lines = [
    { ...line("Mira"), kind: "status" as const, from: "todo" as const, to: "done" as const },
    { ...line("Mira"), kind: "priority" as const, from: "none" as const, to: "high" as const },
    { ...line("Mira"), kind: "priority" as const, from: "high" as const, to: "medium" as const },
    { ...line("Mira"), kind: "priority" as const, from: "medium" as const, to: "none" as const },
    { ...line("Mira"), kind: "assignee" as const, from: null, to: ana },
    { ...line("Mira"), kind: "assignee" as const, from: ana, to: sam },
    { ...line("Mira"), kind: "due" as const, from: null, to: `${now}-01-05` },
    { ...line("Mira"), kind: "due" as const, from: `${now}-01-05`, to: `${now}-02-07` },
    { ...line("Mira"), kind: "due" as const, from: "2020-03-19", to: null },
  ];
  expect(lines.map((each) => describeActivity(each))).toEqual([
    "Mira moved it from To do to Done",
    "Mira set priority to High",
    "Mira changed priority from High to Medium",
    "Mira removed the priority Medium",
    "Mira assigned it to Ana",
    "Mira changed the assignee from Ana to Sam",
    "Mira set the due day to 5 January",
    "Mira changed the due day from 5 January to 7 February",
    "Mira removed the due day of 19 Mar 2020",
  ]);
});

it("says who changed the same property last", () => {
  const activity = [
    { ...line("Mira"), kind: "created" as const },
    { ...line("Kim"), kind: "priority" as const, from: "none" as const, to: "low" as const },
    { ...line("Ana"), kind: "priority" as const, from: "low" as const, to: "high" as const },
    { ...line("Sam"), kind: "status" as const, from: "todo" as const, to: "done" as const },
    { ...line("Ana"), kind: "assignee_left" as const, who: { userId: "sam", name: "Sam" } },
    { ...line("Kim"), kind: "due" as const, from: "2020-03-19", to: null },
  ];
  expect(describeConflict("priority", activity)).toBe(
    "Ana set priority to High. Your change was not saved.",
  );
  expect(describeConflict("status", activity)).toBe(
    "Sam moved it to Done. Your change was not saved.",
  );
  expect(describeConflict("assignee", activity)).toBe(
    "Sam left the workspace, so this issue has no assignee. Your change was not saved.",
  );
  expect(describeConflict("due", activity)).toBe(
    "Kim removed the due day. Your change was not saved.",
  );
});

describe("a link to an issue", () => {
  it("holds its number", () => {
    expect(linkedIssue("issue:12")).toBe(12);
    for (const other of ["issue:0", "issue:FOR-12", "issue:12/x", "page:12", "https://a.example"]) {
      expect(linkedIssue(other)).toBeUndefined();
    }
  });

  it("comes from an address in this workspace, and from nothing else", () => {
    const here = { origin: "https://run.example", pathname: "/w/forma/brain/1" };
    for (const text of ["12", "12?view=all", "12/#comment", "12/"]) {
      expect(pastedIssue(` https://run.example/w/forma/issues/${text}\n`, here)).toBe(12);
    }
    for (const text of [
      "12",
      "https://run.example/w/forma/issues",
      "https://run.example/w/forma/issues/12 and more",
      "See https://run.example/w/forma/issues/12",
      "https://run.example/w/other/issues/12",
      "https://other.example/w/forma/issues/12",
      "https://run.example/w/forma/brain/12",
    ]) {
      expect(pastedIssue(text, here)).toBeUndefined();
    }
  });
});
