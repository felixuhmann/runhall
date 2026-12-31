import { arrange, byId, flat } from "@company/shared";
import type { IssueGroup } from "@company/shared";
import { describe, expect, it } from "vite-plus/test";
import { issue, looker, mira, within, to } from "./issues.fixtures.ts";
import { assignmentTo, moveIssue } from "./move.ts";
import { describeGiven, whyGiven } from "./wording.ts";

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
    const [own, given] = ["web", "app"].map((id) => ({
      assignment: assignmentTo(id),
      dealId: null,
    }));
    const whyOf = (...issues: Array<typeof own>) =>
      describeGiven(
        issues.flatMap((each) => each ?? []),
        places,
        new Map([["northstar", "Northstar"]]),
      );
    expect(whyOf(given)).toBe(why("app"));
    expect([whyOf(own), whyOf(own, own)]).toEqual([null, null]);
    expect(whyOf(given, given)).toBe(
      "These issues have the customer of their project or deal. You can change it there.",
    );
    expect(whyOf(own, given)).toBe(
      "1 of these issues keeps the customer of its project or deal. You can change it there.",
    );
    expect(whyOf(own, given, given)).toBe(
      "2 of these issues keep the customer of their project or deal. You can change it there.",
    );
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
