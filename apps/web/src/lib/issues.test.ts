import type { ChangeIssueInput, IssueList, IssueSummary } from "@company/shared";
import { describe, expect, it } from "vite-plus/test";
import { Refusal } from "./api.ts";
import {
  describeActivity,
  describeLeaving,
  describeRefusal,
  formatDay,
  groupsIn,
  matchingIssues,
  mergeIssues,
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
  parent: null,
  pointsTo: [],
  ...rest,
});
const mira = { userId: "mira", name: "Mira" };
const answer = (rest: Partial<IssueList>): IssueList => ({
  cursor: "20",
  all: false,
  issues: [],
  gone: [],
  ...rest,
});

describe("the list", () => {
  const known = answer({ cursor: "10", all: true, issues: [issue(3), issue(2), issue(1)] });

  it("puts what changed in its place, adds what is new and drops what is gone", () => {
    const merged = mergeIssues(
      known,
      answer({ issues: [issue(4), issue(2, { title: "New" })], gone: ["id-1", "id-9"] }),
    );
    expect(merged.issues.map(({ number, title }) => [number, title])).toEqual([
      [4, "Issue 4"],
      [3, "Issue 3"],
      [2, "New"],
    ]);
    expect(merged).toMatchObject({ cursor: "20", all: true, gone: [] });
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

const line = (name: string) => ({ by: { name, face: null }, at: "2027-01-05T09:00:00.000Z" });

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
    { ...line("Mira"), kind: "relation" as const, side: "parent" as const, number: 2, added: true },
    {
      ...line("Mira"),
      kind: "relation" as const,
      side: "blocks" as const,
      number: 3,
      added: false,
    },
  ];
  expect(lines.map((each) => describeActivity(each, "FOR"))).toEqual([
    "Mira moved it from To do to Done",
    "Mira set priority to High",
    "Mira changed priority from High to Medium",
    "Mira removed the priority Medium",
    "Mira assigned it to Ana",
    "Mira changed the assignee from Ana to Sam",
    "Mira set the due day to 5 January",
    "Mira changed the due day from 5 January to 7 February",
    "Mira removed the due day of 19 Mar 2020",
    "Mira made this a sub-issue of FOR-2",
    "Mira marked this as no longer blocking FOR-3",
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
    { ...line("Ana"), kind: "relation" as const, side: "parent" as const, number: 2, added: true },
    { ...line("Sam"), kind: "relation" as const, side: "child" as const, number: 3, added: true },
    {
      ...line("Kim"),
      kind: "relation" as const,
      side: "duplicate_of" as const,
      number: 4,
      added: true,
    },
    { ...line("Sam"), kind: "relation" as const, side: "blocks" as const, number: 5, added: true },
  ];
  const changes: Array<ChangeIssueInput> = [
    { property: "priority", from: "none", to: "low" },
    { property: "status", from: "todo", to: "canceled" },
    { property: "assignee", from: "sam", to: "kim" },
    { property: "due", from: "2020-03-19", to: "2020-03-20" },
    { property: "parent", from: null, to: 9 },
    { property: "relation", side: "duplicate_of", other: 9, added: true, status: "todo" },
  ];
  const refused = (property: ChangeIssueInput["property"], code = "changed_elsewhere") =>
    describeRefusal(
      new Refusal(code),
      changes.find((change) => change.property === property)!,
      activity,
      "FOR",
    );
  expect(refused("priority")).toBe("Ana set priority to High. Your change was not saved.");
  expect(refused("status")).toBe("Sam moved it to Done. Your change was not saved.");
  expect(refused("assignee")).toBe(
    "Sam left the workspace, so this issue has no assignee. Your change was not saved.",
  );
  expect(refused("due")).toBe("Kim removed the due day. Your change was not saved.");
  expect(refused("parent")).toBe("Ana made this a sub-issue of FOR-2. Your change was not saved.");
  expect(refused("relation")).toBe(
    "Kim marked this as a duplicate of FOR-4. Your change was not saved.",
  );
  activity.push({
    ...line("Mira"),
    kind: "status" as const,
    from: "todo" as const,
    to: "done" as const,
  });
  expect(refused("relation")).toBe("Mira moved it to Done. Your change was not saved.");
  for (const property of ["parent", "relation"] as const) {
    expect(refused(property, "invalid")).toBe(
      "That issue is no longer there. Your change was not saved.",
    );
  }
  expect(refused("parent", "issue_loop")).toBe("This would link an issue back to itself.");
});

it("finds an issue by its key or its title, and first the one that is named", () => {
  const all = [issue(12), issue(2, { title: "Pay for 12 seats" }), issue(1)];
  const numbers = (text: string) => matchingIssues(all, "FOR", text).map(({ number }) => number);
  expect(numbers(" SEATS ")).toEqual([2]);
  expect(numbers("for-1")).toEqual([1, 12]);
  expect(numbers("1")).toEqual([1, 12, 2]);
  expect(numbers("")).toEqual([12, 2, 1]);
  expect(numbers("rent")).toEqual([]);
});
