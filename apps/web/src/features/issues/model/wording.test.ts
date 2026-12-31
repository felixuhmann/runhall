import type { ProblemCode } from "@company/shared";
import { describe, expect, it } from "vite-plus/test";
import { describeActivity, describeIssueRefusal } from "./wording.ts";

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
