import { VIEW_FILTER, arrange, byId, flat, matches, matchesAll, noFilter } from "@company/shared";
import type {
  ArrangedGroup,
  IssueFilter,
  IssueGroup,
  IssueList,
  IssueSummary,
  IssueView,
  ProblemCode,
  SavedIssueView,
} from "@company/shared";
import { describe, expect, it } from "vite-plus/test";
import { formatDay } from "@/lib/format/time";
import {
  issuePath,
  issueViews,
  issuesPath,
  linkedIssue,
  pastedIssue,
  readAddress,
  withoutFilters,
} from "./address.ts";
import type { IssueAddress } from "./address.ts";
import { arrangementOf, hasFilter, matchingIssues, titleOf } from "./arrangement.ts";
import { mergeIssues, sinceOf } from "./merge.ts";
import { assignmentTo, moveIssue, placeIn } from "./move.ts";
import { startIn } from "./start.ts";
import { describeActivity, describeLeaving, describeIssueRefusal, whyGiven } from "./wording.ts";

const issue = (number: number, rest: Partial<IssueSummary> = {}): IssueSummary => ({
  id: `id-${number}`,
  number,
  title: `Issue ${number}`,
  status: "todo",
  priority: "none",
  assignee: null,
  agentId: null,
  dueOn: null,
  parent: null,
  pointsTo: [],
  labelIds: [],
  assignment: null,
  dealId: null,
  companyId: null,
  position: null,
  ...rest,
});
const looker = { me: "mira", today: "2027-01-05", projects: new Map(), deals: new Map() };
const mira = { userId: "mira", name: "Mira" };
const usual = readAddress("");
const start = (view: IssueView, filter: Partial<IssueFilter> = {}) =>
  startIn({ ...usual, ...filter, view }, looker);
const within = (group: IssueGroup, key: string, filter?: Partial<IssueFilter>) =>
  startIn({ ...usual, ...filter, view: filter ? "all" : "mine", group }, looker, { group, key });
const to = (key: string, issues: Array<IssueSummary> = []): ArrangedGroup => ({
  key,
  name: null,
  issues,
});
const opened = (path: string) => readAddress(new URL(path, "http://runhall.test"));
const answer = (rest: Partial<IssueList>): IssueList => ({
  cursor: "20",
  all: false,
  issuePrefix: "FOR",
  issues: [],
  gone: [],
  labels: [],
  agents: [],
  projects: [],
  deals: [],
  companies: [],
  views: [],
  ...rest,
});

describe("the list", () => {
  it("replaces all projects, also with none", () => {
    const app = {
      id: "app",
      name: "App",
      status: "backlog" as const,
      leadId: null,
      companyId: null,
      milestones: [],
    };
    const known = answer({ all: true, issues: [issue(1)], projects: [app] });
    expect(mergeIssues(known, answer({})).projects).toEqual([]);
  });

  it("replaces all companies, also with none", () => {
    const northstar = { id: "northstar", name: "Northstar" };
    const known = answer({ all: true, issues: [issue(1)], companies: [northstar] });
    const renamed = { ...northstar, name: "Northstar GmbH" };
    expect(mergeIssues(known, answer({ companies: [renamed] })).companies).toEqual([renamed]);
    expect(mergeIssues(known, answer({})).companies).toEqual([]);
  });

  it("replaces all views, also with none", () => {
    const urgent = {
      id: "urgent",
      name: "Urgent",
      ...issueViews.keep(readAddress("?priority=urgent")),
      revision: 1,
    };
    const known = answer({ all: true, issues: [issue(1)], views: [urgent] });
    const renamed = { ...urgent, name: "On fire" };
    expect(mergeIssues(known, answer({ views: [renamed] })).views).toEqual([renamed]);
    expect(mergeIssues(known, answer({})).views).toEqual([]);
  });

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

  it("takes the labels of every answer, also when there are none any more", () => {
    const [bug, defect] = [
      { id: "bug", name: "Bug" },
      { id: "bug", name: "Defect" },
    ];
    const before = { ...known, labels: [bug] };
    expect(mergeIssues(before, answer({ labels: [defect] })).labels).toEqual([defect]);
    expect(mergeIssues(before, answer({})).labels).toEqual([]);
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
  const numbers = (view: IssueView) =>
    issues.flatMap((each) => (matches(each, VIEW_FILTER[view], looker) ? [each.number] : []));

  it("holds what belongs to it", () => {
    expect(numbers("active")).toEqual([5, 4, 3, 2]);
    expect(numbers("backlog")).toEqual([7]);
    expect(numbers("mine")).toEqual([7, 4]);
    expect(numbers("all")).toEqual([7, 6, 5, 4, 3, 2, 1]);
  });

  it("knows what stands before and after an issue, and when it is not there", () => {
    const both = issue(3);
    const groups = [to("bug", [issue(5), both]), to("idea", [both, issue(4)])];
    expect([5, 3, 4, 6].map((number) => placeIn(groups, number))).toEqual([
      { position: 1, count: 3, previous: undefined, next: 3 },
      { position: 2, count: 3, previous: 5, next: 4 },
      { position: 3, count: 3, previous: 3, next: undefined },
      null,
    ]);
  });

  it("gives its own values to an issue that is added in it, or those of a group", () => {
    const plain = {
      status: "todo",
      priority: "none",
      assigneeId: null,
      labelIds: [],
      assignment: null,
      dueOn: null,
      dealId: null,
      companyId: null,
      parent: null,
    };
    expect(start("all")).toEqual(plain);
    expect(start("backlog")).toEqual({ ...plain, status: "backlog" });
    expect(start("mine")).toEqual({ ...plain, assigneeId: "mira" });
    expect(start("active")).toEqual(plain);
    expect(within("status", "done")).toMatchObject({ status: "done", assigneeId: "mira" });
    expect(within("priority", "high")).toMatchObject({ priority: "high" });
    expect(within("assignee", "sam")).toMatchObject({ assigneeId: "sam" });
    expect(within("assignee", "none")).toMatchObject({ assigneeId: null });
    expect(within("label", "bug")).toMatchObject({ labelIds: ["bug"], assigneeId: "mira" });
    expect(within("label", "none")).toMatchObject({ labelIds: [] });
    // Nobody gives an issue to an agent in passing.
    expect(within("agent", "cleo")).toEqual(start("mine"));
    expect(within("project", "none")).toMatchObject({ assignment: null });
    expect(within("project", "app")).toMatchObject({
      assignment: { projectId: "app", milestoneId: null },
    });
    expect(within("customer", "northstar")).toMatchObject({ companyId: "northstar" });
    expect(within("customer", "none")).toMatchObject({ companyId: null });
  });

  it("gives an issue the customer it is added for, also in a project", () => {
    const northstar = { customer: ["northstar"] };
    const both = {
      assignment: { projectId: "app", milestoneId: null },
      companyId: "northstar",
    };
    expect(start("all", northstar)).toMatchObject({ assignment: null, companyId: "northstar" });
    expect(start("all", { ...northstar, project: ["app"] })).toMatchObject(both);
    expect(within("project", "app", northstar)).toMatchObject(both);
    expect(within("customer", "northstar", { project: ["app"] })).toMatchObject(both);
    expect(within("customer", "halden", northstar)).toMatchObject({ companyId: "halden" });
  });

  it("gives an issue only what all filters leave no choice about", () => {
    const filter = {
      status: ["in_review", "done"],
      priority: ["high"],
      label: ["bug"],
      project: ["app"],
    } satisfies Partial<IssueFilter>;
    expect(start("active", filter)).toEqual({
      status: "in_review",
      priority: "high",
      assigneeId: null,
      labelIds: ["bug"],
      assignment: { projectId: "app", milestoneId: null },
      dueOn: null,
      dealId: null,
      companyId: null,
      parent: null,
    });
    // Several values are a choice, and so are values that exclude each other.
    expect(start("all", { priority: ["high", "urgent"], label: ["bug", "idea"] })).toMatchObject({
      priority: "none",
      labelIds: [],
    });
    expect(start("mine", { assignee: ["ana"] }).assigneeId).toBeNull();
    // Whoever looks has no preference among several, but Me and their own name are one person.
    for (const [assignee, assigneeId] of [
      [["ana"], "ana"],
      [["me"], "mira"],
      [["me", "mira"], "mira"],
      [["ana", "mira"], null],
      [["me", "ana"], null],
      [["me", "none"], null],
      [["none"], null],
    ] as const) {
      expect(start("all", { assignee: [...assignee] }).assigneeId).toBe(assigneeId);
    }
    expect(start("all", { deal: ["spring"] })).toMatchObject({ dealId: "spring" });
    expect(start("all", { deal: ["any"] })).toMatchObject({ dealId: null });
    expect(start("all", { label: ["none"], project: ["none"] })).toMatchObject({
      labelIds: [],
      assignment: null,
      companyId: null,
    });
    // The group wins, except that an issue can have both labels.
    const bugs = { priority: ["high" as const], label: ["bug"] };
    expect(within("priority", "low", bugs)).toMatchObject({ priority: "low", labelIds: ["bug"] });
    expect(within("label", "idea", bugs).labelIds).toEqual(["idea", "bug"]);
    expect(within("label", "bug", bugs).labelIds).toEqual(["bug"]);
    // An agent would start to work.
    expect(start("all", { agent: ["cleo"] })).toEqual(start("all"));
  });

  it("counts what someone leaves behind", () => {
    expect(describeLeaving("Mira is", answer({ issues }), [], "mira")).toBe(
      " Mira is assigned 2 open issues. They will have no assignee.",
    );
    expect(describeLeaving("You are", answer({ issues: issues.slice(3) }), [], "mira")).toBe(
      " You are assigned 1 open issue. It will have no assignee.",
    );
    expect(describeLeaving("Sam is", answer({ issues }), [], "sam")).toBe("");
    const projects = (["backlog", "in_progress", "completed"] as const).map((status) => ({
      id: status,
      name: "App",
      status,
      leadId: "mira",
      companyId: null,
      milestones: [],
    }));
    expect(describeLeaving("Mira is", answer({ projects }), [], "mira")).toBe(
      " Mira is the lead of 2 open projects. They will have no lead.",
    );
    expect(
      describeLeaving("You are", answer({ issues, projects: projects.slice(1) }), [], "mira"),
    ).toBe(
      " You are assigned 2 open issues. They will have no assignee. You are the lead of 1 open project. It will have no lead.",
    );
    const owned = (["in_progress", "planned", "canceled"] as const).map((status) => ({
      kind: "objective" as const,
      id: status,
      name: "Ten teams",
      summary: null,
      lead: { userId: "mira", name: "Mira" },
      status,
      startOn: null,
      targetOn: null,
      latest: null,
      progress: { done: 0, of: 0 },
    }));
    expect(describeLeaving("Mira is", answer({}), owned, "mira")).toBe(
      " Mira is the owner of 2 open objectives. They will have no owner.",
    );
    expect(describeLeaving("Mira is", answer({}), owned.slice(1), "mira")).toBe(
      " Mira is the owner of 1 open objective. It will have no owner.",
    );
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
  const [cleo, scout] = [
    { id: "cleo", name: "Cleo" },
    { id: "scout", name: "Scout" },
  ];
  const [app, web] = [
    { id: "app", name: "App" },
    { id: "web", name: "Web" },
  ];
  const [northstar, halden] = [
    { id: "northstar", name: "Northstar" },
    { id: "halden", name: "Halden Studio" },
  ];
  const beta = { project: app, milestone: { id: "beta", name: "Beta" } };
  const now = new Date().getFullYear();
  const lines = [
    { ...line("Mira"), kind: "status" as const, from: "todo" as const, to: "done" as const },
    { ...line("Mira"), kind: "priority" as const, from: "none" as const, to: "high" as const },
    { ...line("Mira"), kind: "priority" as const, from: "high" as const, to: "medium" as const },
    { ...line("Mira"), kind: "priority" as const, from: "medium" as const, to: "none" as const },
    { ...line("Mira"), kind: "assignee" as const, from: null, to: ana },
    { ...line("Mira"), kind: "assignee" as const, from: ana, to: sam },
    { ...line("Mira"), kind: "agent" as const, from: null, to: cleo },
    { ...line("Mira"), kind: "agent" as const, from: cleo, to: scout },
    { ...line("Mira"), kind: "agent" as const, from: scout, to: null },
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
    { ...line("Mira"), kind: "label" as const, label: { id: "bug", name: "Bug" }, added: true },
    { ...line("Mira"), kind: "label" as const, label: { id: "bug", name: "Bug" }, added: false },
    {
      ...line("Mira"),
      kind: "project" as const,
      from: null,
      to: { project: app, milestone: null },
    },
    {
      ...line("Mira"),
      kind: "project" as const,
      from: { project: app, milestone: null },
      to: beta,
    },
    {
      ...line("Mira"),
      kind: "project" as const,
      from: beta,
      to: { project: app, milestone: null },
    },
    {
      ...line("Mira"),
      kind: "project" as const,
      from: { project: web, milestone: null },
      to: beta,
    },
    { ...line("Mira"), kind: "project" as const, from: beta, to: null },
    { ...line("Mira"), kind: "customer" as const, from: null, to: northstar },
    { ...line("Mira"), kind: "customer" as const, from: northstar, to: halden },
    { ...line("Mira"), kind: "customer" as const, from: halden, to: null },
  ];
  expect(lines.map((each) => describeActivity(each, "FOR"))).toEqual([
    "Mira moved it from To do to Done",
    "Mira set priority to High",
    "Mira changed priority from High to Medium",
    "Mira removed the priority Medium",
    "Mira assigned it to Ana",
    "Mira changed the assignee from Ana to Sam",
    "Mira gave it to Cleo",
    "Mira changed the agent from Cleo to Scout",
    "Mira took it from Scout",
    "Mira set the due day to 5 January",
    "Mira changed the due day from 5 January to 7 February",
    "Mira removed the due day of 19 Mar 2020",
    "Mira made this a sub-issue of FOR-2",
    "Mira marked this as no longer blocking FOR-3",
    "Mira added the label Bug",
    "Mira removed the label Bug",
    "Mira moved it to the project App",
    "Mira moved it to the milestone Beta",
    "Mira took it out of the milestone Beta",
    "Mira moved it from the project Web to App, milestone Beta",
    "Mira took it out of the project App",
    "Mira set the customer to Northstar",
    "Mira changed the customer from Northstar to Halden Studio",
    "Mira removed the customer Halden Studio",
  ]);
});

const refusal = (error: ProblemCode) => Object.assign(new Error("Refused"), { error });

describe("a change that is refused", () => {
  const bug = { id: "bug", name: "Bug" };
  const activity = [
    { ...line("Mira"), kind: "created" as const },
    { ...line("Kim"), kind: "priority" as const, from: "none" as const, to: "low" as const },
    { ...line("Ana"), kind: "priority" as const, from: "low" as const, to: "high" as const },
    { ...line("Sam"), kind: "status" as const, from: "todo" as const, to: "done" as const },
    { ...line("Kim"), kind: "label" as const, label: bug, added: false },
    { ...line("Ana"), kind: "label" as const, label: { id: "idea", name: "Idea" }, added: false },
    { ...line("Ana"), kind: "label" as const, label: bug, added: true },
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
  const elsewhere = refusal("changed_elsewhere");
  const status = { property: "status", from: "todo", to: "canceled" } as const;

  it("names who changed the same property last", () => {
    expect(
      describeIssueRefusal(
        elsewhere,
        { property: "priority", from: "low", to: "urgent" },
        activity,
        "FOR",
      ),
    ).toBe("Ana set priority to High. Your change was not saved.");
    const moved = "Sam moved it to Done. Your change was not saved.";
    expect(describeIssueRefusal(elsewhere, status, activity, "FOR")).toBe(moved);
    expect(
      describeIssueRefusal(
        elsewhere,
        { property: "position", to: "5", change: status },
        activity,
        "FOR",
      ),
    ).toBe(moved);
    expect(
      describeIssueRefusal(
        elsewhere,
        { property: "assignee", from: "sam", to: "ana" },
        activity,
        "FOR",
      ),
    ).toBe("Sam left the workspace, so this issue has no assignee. Your change was not saved.");
    expect(
      describeIssueRefusal(
        elsewhere,
        { property: "label", from: "bug", to: "idea" },
        activity,
        "FOR",
      ),
    ).toBe("Kim removed the label Bug. Your change was not saved.");
    expect(
      describeIssueRefusal(
        elsewhere,
        { property: "due", from: "2020-03-19", to: "2027-01-05" },
        activity,
        "FOR",
      ),
    ).toBe("Kim removed the due day. Your change was not saved.");
    expect(describeIssueRefusal(elsewhere, status, [], "FOR")).toBe(
      "This changed elsewhere. Your change was not saved.",
    );
  });

  it("names what is gone", () => {
    expect(describeIssueRefusal(refusal("not_found"), "trash", [], "FOR")).toBe(
      "Someone moved this issue to Trash.",
    );
    expect(
      describeIssueRefusal(
        refusal("invalid"),
        { property: "label", from: null, to: "bug" },
        [],
        "FOR",
      ),
    ).toBe("Someone deleted this label. Your change was not saved.");
    expect(
      describeIssueRefusal(
        refusal("invalid"),
        { property: "agent", from: null, to: "cleo" },
        [],
        "FOR",
      ),
    ).toBe("You can’t use this agent any more. Your change was not saved.");
    expect(
      describeIssueRefusal(
        refusal("model_removed"),
        { property: "agent", from: null, to: "cleo" },
        [],
        "FOR",
      ),
    ).toContain("has no model to work with");
    expect(
      describeIssueRefusal(
        refusal("invalid"),
        { property: "project", from: null, to: { projectId: "app", milestoneId: null } },
        [],
        "FOR",
      ),
    ).toBe("That project or milestone is no longer there. Your change was not saved.");
    const customer = { property: "customer", from: null, to: "northstar" } as const;
    expect(describeIssueRefusal(refusal("invalid"), customer, [], "FOR")).toBe(
      "This company is no longer there. Your change was not saved.",
    );
    expect(describeIssueRefusal(refusal("customer_given"), customer, [], "FOR")).toBe(
      "This issue has the customer of its project or its deal.",
    );
    const deal = { property: "deal", from: null, to: "spring" } as const;
    expect(describeIssueRefusal(refusal("invalid"), deal, [], "FOR")).toBe(
      "That deal is no longer there. Your change was not saved.",
    );
  });

  it("names what a relation or a parent met", () => {
    const parent = { property: "parent", from: null, to: 9 } as const;
    const original = {
      property: "relation",
      side: "duplicate_of",
      other: 9,
      added: true,
      status: "todo",
    } as const;
    expect(describeIssueRefusal(elsewhere, parent, activity, "FOR")).toBe(
      "Ana made this a sub-issue of FOR-2. Your change was not saved.",
    );
    expect(describeIssueRefusal(elsewhere, original, activity, "FOR")).toBe(
      "Kim marked this as a duplicate of FOR-4. Your change was not saved.",
    );
    const closed = {
      ...line("Mira"),
      kind: "status" as const,
      from: "todo" as const,
      to: "done" as const,
    };
    expect(describeIssueRefusal(elsewhere, original, [...activity, closed], "FOR")).toBe(
      "Mira moved it to Done. Your change was not saved.",
    );
    for (const change of [parent, original]) {
      expect(describeIssueRefusal(refusal("invalid"), change, [], "FOR")).toBe(
        "That issue is no longer there. Your change was not saved.",
      );
    }
    expect(describeIssueRefusal(refusal("issue_loop"), parent, activity, "FOR")).toBe(
      "This would link an issue back to itself.",
    );
  });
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

describe("the address of a list", () => {
  const uuid = "0b7c1f7e-6d0c-4b53-9d0a-0a4f5d3c2b1a";

  it("leaves out what is usual and names the rest", () => {
    expect(issuesPath("w1")).toBe("/w/w1/issues");
    expect(
      issuesPath("w1", { view: "active", group: "status", order: "priority", status: [] }),
    ).toBe("/w/w1/issues");
    const shown: IssueAddress = {
      view: "all",
      status: ["todo", "done"],
      priority: ["high"],
      assignee: ["me", uuid],
      agent: [uuid],
      label: [uuid, "none"],
      project: ["none", uuid],
      deal: ["any", uuid],
      customer: [uuid],
      due: ["overdue"],
      group: "assignee",
      order: "manual",
      layout: "board",
      fromProject: null,
      fromCompany: null,
      fromSales: false,
      saved: null,
      edit: null,
    };
    const path = issuePath("w1", 3, shown);
    expect(path).toBe(
      `/w/w1/issues/3?view=all&status=todo,done&priority=high&assignee=me,${uuid}&agent=${uuid}&label=${uuid},none&project=none,${uuid}&deal=any,${uuid}&customer=${uuid}&due=overdue&group=assignee&order=manual&layout=board`,
    );
    expect(opened(path)).toEqual(shown);
  });

  it("holds the filter of the view beside that of the person", () => {
    const mine = opened("/x?view=mine&priority=high&group=label&order=due&layout=board");
    expect(arrangementOf(mine)).toEqual({
      filters: [VIEW_FILTER.mine, { ...noFilter, priority: ["high"] }],
      group: "label",
      order: "due",
      layout: "board",
    });
    expect(arrangementOf(opened("/x?view=trash")).filters).toEqual([VIEW_FILTER.active, noFilter]);
  });

  it("stays in the project whose issues are open, whatever else is filtered", () => {
    const shown = opened(`/x?fromProject=${uuid}&priority=high`);
    expect(arrangementOf(shown).filters).toEqual([
      { ...noFilter, project: [uuid] },
      { ...noFilter, priority: ["high"] },
    ]);
    expect(issuesPath("w1", shown)).toBe(`/w/w1/projects/${uuid}/issues?priority=high`);
    const path = issuePath("w1", 3, shown);
    expect(path).toBe(`/w/w1/issues/3?priority=high&fromProject=${uuid}`);
    expect(opened(path)).toEqual(shown);
    expect(startIn(shown, looker)).toMatchObject({
      status: "todo",
      assigneeId: null,
      assignment: { projectId: uuid, milestoneId: null },
    });
    expect(hasFilter({ ...shown, ...noFilter })).toBe(false);
    expect(opened("/x?fromProject=app").fromProject).toBeNull();
  });

  it("stays with the company whose issues are open, whatever else is filtered", () => {
    const shown = opened(`/x?fromCompany=${uuid}&priority=high`);
    expect(arrangementOf(shown).filters).toEqual([
      { ...noFilter, customer: [uuid] },
      { ...noFilter, priority: ["high"] },
    ]);
    expect(issuesPath("w1", shown)).toBe(`/w/w1/sales/companies/${uuid}/issues?priority=high`);
    const path = issuePath("w1", 3, shown);
    expect(path).toBe(`/w/w1/issues/3?priority=high&fromCompany=${uuid}`);
    expect(opened(path)).toEqual(shown);
    expect(startIn(shown, looker)).toMatchObject({ assignment: null, companyId: uuid });
    expect(hasFilter({ ...shown, ...noFilter })).toBe(false);
  });

  it("stays with the follow-ups of Sales, all of them or mine", () => {
    const all = opened("/x?fromSales=true&view=all&group=due&deal=none");
    expect(arrangementOf(all).filters).toEqual([
      { ...noFilter, status: ["backlog", ...VIEW_FILTER.active.status], deal: ["any"] },
      { ...noFilter, deal: ["none"] },
    ]);
    expect(titleOf(all, undefined)).toBe("Follow-ups");
    const mine: IssueAddress = { ...all, view: "mine", deal: [uuid] };
    expect(arrangementOf(mine).filters[0]).toMatchObject({ assignee: ["me"], deal: ["any"] });
    expect(titleOf(mine, undefined)).toBe("My follow-ups");
    expect(issuesPath("w1", mine)).toBe(`/w/w1/sales/follow-ups?view=mine&deal=${uuid}&group=due`);
    const path = issuePath("w1", 3, mine);
    expect(path).toBe(`/w/w1/issues/3?view=mine&deal=${uuid}&group=due&fromSales=true`);
    expect(opened(path)).toEqual(mine);
    // Whoever adds one there does it, and the deal is known when they filter by it.
    expect(startIn(mine, looker)).toMatchObject({ assigneeId: "mira", dealId: uuid });
    expect(startIn(all, looker)).toMatchObject({ assigneeId: "mira", dealId: null });
    expect(hasFilter({ ...mine, ...noFilter })).toBe(false);
  });

  it("knows whether someone filters", () => {
    expect(hasFilter(opened("/x?view=mine&group=label&order=due&layout=board"))).toBe(false);
    for (const field of [
      "status=todo",
      "priority=low",
      "assignee=me",
      "agent=none",
      "label=none",
      "project=none",
      "deal=any",
      "due=week",
    ]) {
      expect(hasFilter(opened(`/x?${field}`))).toBe(true);
    }
  });

  it("drops what it does not know and keeps the rest", () => {
    expect(
      opened("/x?view=mine&status=todo,waiting&assignee=me,mira&due=soon&order=loud&layout=board"),
    ).toMatchObject({
      view: "mine",
      status: ["todo"],
      assignee: ["me"],
      due: [],
      order: "priority",
      layout: "board",
    });
  });
});

/** What an address shows while there are these saved views. */
const shownBy = (path: string, views: Array<SavedIssueView>) => {
  const shown = issueViews.resolve(opened(path), views);
  expect(shown).not.toBeNull();
  return shown ?? opened("/x");
};

/** Applies a change to an address, as the browser does. */
const changed = (path: string, next: Partial<IssueAddress>, saved: SavedIssueView) => {
  const written = opened(path);
  const shown = shownBy(path, [saved]);
  return issuesPath("w1", { ...written, ...issueViews.changeOf(shown, next, saved) });
};

describe("a saved view", () => {
  const id = "0b7c1f7e-6d0c-4b53-9d0a-0a4f5d3c2b1a";
  const view = (query: string, revision = 1): SavedIssueView => ({
    id,
    name: "Urgent work",
    ...issueViews.keep(readAddress(query)),
    revision,
  });
  const board = view("?priority=high&group=label&order=newest&layout=board");
  const list = view("?priority=low", 2);
  it("is what it is now behind its short address, on the list and on an issue", () => {
    const short = `/w/w1/issues?saved=${id}`;
    expect(issuesPath("w1", { saved: id })).toBe(short);
    expect(shownBy(short, [board])).toMatchObject({ ...board.settings, saved: id, edit: null });
    expect(shownBy(short, [list])).toMatchObject(list.settings);
    // Whatever else stands there without a revision does not count.
    expect(shownBy(`${short}&priority=urgent`, [list])).toMatchObject(list.settings);
    expect(issueViews.resolve(opened(short), [])).toBeNull();
    const shown = shownBy(short, [board]);
    expect(issuesPath("w1", shown)).toBe(short);
    expect(issuePath("w1", 3, shown)).toBe(`/w/w1/issues/3?saved=${id}`);
    expect(titleOf(shown, board)).toBe("Urgent work");
    expect(titleOf(shown, undefined)).toBe("Saved view");
    expect(titleOf(opened("/x?view=mine"), undefined)).toBe("My issues");
  });

  it("keeps all of my choice from the first change on, whatever others save", () => {
    const short = `/w/w1/issues?saved=${id}`;
    const mine = changed(short, { priority: [] }, board);
    expect(mine).toBe(`/w/w1/issues?group=label&order=newest&layout=board&saved=${id}&edit=1`);
    const more = changed(mine, { layout: "list", group: "status", order: "priority" }, list);
    // Everything is as usual by now, and still it is not the view.
    expect(more).toBe(`${short}&edit=1`);
    const shown = shownBy(more, [list]);
    expect(shown).toMatchObject({ priority: [], layout: "list", edit: 1 });
    expect(shownBy(more, [])).toEqual(shown);
    expect(opened(issuePath("w1", 3, shown))).toEqual(shown);
  });

  it("stands behind its short address again once my changes are saved", () => {
    const shown = shownBy(`/x?saved=${id}&edit=1&priority=low&view=all`, [board]);
    expect(issuesPath("w1", issueViews.afterUpdate(shown, shown, 2))).toBe(
      `/w/w1/issues?saved=${id}`,
    );
    // What I changed meanwhile stays mine and begins from what I saved.
    const more = { ...shown, priority: ["high" as const] };
    expect(issueViews.afterUpdate(more, shown, 2)).toEqual({ ...more, edit: 2 });
  });

  it("lets go of the view it began from like of a filter", () => {
    const shown = shownBy(`/x?saved=${id}`, [board]);
    expect(hasFilter({ ...shown, ...noFilter })).toBe(true);
    const wide = { ...shown, ...withoutFilters(shown) };
    expect(hasFilter(wide)).toBe(false);
    expect(wide).toMatchObject({ view: "all", priority: [], group: "label", layout: "board" });
    expect(withoutFilters(opened("/x?view=mine"))).toEqual(noFilter);
  });

  it("means whoever looks by Me, also beside a person", () => {
    const { settings } = view(`?view=mine&assignee=${id}`);
    const { filters } = arrangementOf(settings);
    const hers = issue(1, { assignee: { userId: id, name: "Ana" } });
    expect(matchesAll(hers, filters, { ...looker, me: id })).toBe(true);
    expect(matchesAll(hers, filters, { ...looker, me: "sam" })).toBe(false);
  });
});

const choice = (id: string, companyId: string | null) => ({
  id,
  name: id,
  status: "backlog" as const,
  leadId: null,
  companyId,
  milestones: [],
});

describe("moving an issue", () => {
  const labelled = issue(3, { assignee: mira, labelIds: ["bug", "idea"] });
  const move = (group: IssueGroup, from: string, key: string) =>
    moveIssue({ group, order: "newest" }, labelled, from, to(key), 0, looker.today);

  it("changes what the group stands for and nothing else", () => {
    expect(move("status", "todo", "done")).toEqual({
      property: "status",
      from: "todo",
      to: "done",
    });
    expect(move("priority", "none", "low")).toEqual({
      property: "priority",
      from: "none",
      to: "low",
    });
    expect(move("assignee", "mira", "none")).toEqual({
      property: "assignee",
      from: "mira",
      to: null,
    });
    expect(move("label", "bug", "plan")).toEqual({ property: "label", from: "bug", to: "plan" });
    expect(move("label", "none", "plan")).toEqual({ property: "label", from: null, to: "plan" });
    expect(move("status", "todo", "todo")).toBeNull();
    // Dragging gives no issue to an agent, because that starts work.
    expect(move("agent", "none", "cleo")).toBeNull();
    expect(move("agent", "cleo", "none")).toBeNull();
    // Another project has other milestones.
    const assignment = { projectId: "app", milestoneId: "beta" };
    const place = (from: string, key: string) =>
      moveIssue(
        { group: "project", order: "newest" },
        issue(1, { assignment }),
        from,
        to(key),
        0,
        looker.today,
      );
    expect(place("app", "web")).toEqual({
      property: "project",
      from: assignment,
      to: { projectId: "web", milestoneId: null },
    });
    expect(place("app", "none")).toMatchObject({ from: assignment, to: null });
    expect(place("app", "app")).toBeNull();
    expect(move("customer", "none", "northstar")).toEqual({
      property: "customer",
      from: null,
      to: "northstar",
    });
    expect(move("customer", "northstar", "none")).toMatchObject({ from: "northstar", to: null });
  });

  it("sets the day of a group that stands for one, and none for the others", () => {
    const due = issue(1, { dueOn: "2027-01-01" });
    const day = (key: string) =>
      moveIssue({ group: "due", order: "due" }, due, "overdue", to(key), 0, looker.today);
    expect(day("today")).toEqual({ property: "due", from: "2027-01-01", to: "2027-01-05" });
    expect(day("tomorrow")).toMatchObject({ to: "2027-01-06" });
    expect(day("none")).toMatchObject({ to: null });
    expect([day("week"), day("later"), day("closed")]).toEqual([null, null, null]);
    expect(within("due", "tomorrow").dueOn).toBe("2027-01-06");
    expect(within("due", "later").dueOn).toBeNull();
  });

  it("says whose the project or the deal is, where nobody can choose a customer", () => {
    const places = {
      projects: byId([choice("app", "northstar"), choice("web", null)]),
      deals: byId([
        { id: "spring", name: "Spring campaign", companyId: "northstar", state: "open" as const },
      ]),
    };
    const why = (projectId: string | null, dealId: string | null = null) =>
      whyGiven(
        { assignment: assignmentTo(projectId), dealId },
        places,
        new Map([["northstar", "Northstar"]]),
      );
    expect(why("web", "spring")).toBe(
      "The deal Spring campaign belongs to Northstar, and so do all its issues. You can change its customer there.",
    );
    expect(why("app")).toBe(
      "The project app belongs to Northstar, and so do all its issues. You can change its customer there.",
    );
    expect(why("web")).toBeNull();
    expect(why(null)).toBeNull();
  });

  it("by hand puts it exactly there, together with the change", () => {
    const by = { group: "status", order: "manual" } as const;
    const all = { filters: [], ...by, layout: "list" } as const;
    const start = [4, 3, 2, 1].map((number) => issue(number));
    const after = (moved: number, index: number) => {
      const target = start.find(({ number }) => number === moved) ?? issue(moved);
      const input = moveIssue(by, target, "todo", to("todo", start), index, looker.today);
      if (input?.property !== "position") {
        return null;
      }
      expect(input.change).toBeNull();
      const position = input.to;
      return flat(
        arrange(
          start.map((each) => (each.number === moved ? { ...each, position } : each)),
          { ...all, filters: [] },
          looker,
          new Map(),
        ),
      ).map(({ number }) => number);
    };
    expect(after(3, 0)).toEqual([3, 4, 2, 1]);
    expect(after(3, 2)).toEqual([4, 2, 3, 1]);
    expect(after(3, 3)).toEqual([4, 2, 1, 3]);
    expect(after(3, 1)).toBeNull();
    expect(moveIssue(by, labelled, "todo", to("done"), 0, looker.today)).toMatchObject({
      property: "position",
      change: { property: "status", from: "todo", to: "done" },
    });
  });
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
