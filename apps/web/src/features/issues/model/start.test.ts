import { VIEW_FILTER, matches } from "@company/shared";
import type { IssueFilter, IssueView } from "@company/shared";
import { describe, expect, it } from "vite-plus/test";
import { issue, looker, mira, start, within, to, answer } from "./issues.fixtures.ts";
import { placeIn } from "./move.ts";
import { describeLeaving } from "./wording.ts";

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
