import type { IssueGroup } from "@company/shared";
import { issueGroup } from "@company/shared";
import { describe, expect, it } from "vite-plus/test";
import { canMove, isClosedGroup } from "./drop.ts";
import { issue, looker, mira } from "./issues.fixtures.ts";

const isClosed = (group: IssueGroup, key: string) =>
  isClosedGroup(group, key, [mira], looker.today);

const drag = (group: IssueGroup, from: string, to: string, labelIds: Array<string> = []) =>
  canMove({ group, order: "newest" }, issue(1, { labelIds }), from, to);

describe("a group that takes no issue", () => {
  it("is any group of agents, because a drop would start paid work", () => {
    expect([isClosed("agent", "cleo"), isClosed("agent", "none")]).toEqual([true, true]);
  });

  it("is that of someone who left", () => {
    expect([isClosed("assignee", "ana"), isClosed("assignee", "mira")]).toEqual([true, false]);
    expect(isClosed("assignee", "none")).toBe(false);
  });

  it("is one of several days", () => {
    const keys = ["overdue", "today", "tomorrow", "week", "later", "none", "closed"];
    expect(keys.filter((key) => isClosed("due", key))).toEqual([
      "overdue",
      "week",
      "later",
      "closed",
    ]);
  });

  it("is none of the other groups", () => {
    const others = issueGroup.options.filter(
      (group) => !["agent", "assignee", "due"].includes(group),
    );
    expect(others.map((group) => isClosed(group, "ana"))).toEqual(others.map(() => false));
  });
});

describe("dragging an issue", () => {
  it("within its group needs an order by hand", () => {
    expect(drag("status", "todo", "todo")).toBe(false);
    expect(canMove({ group: "status", order: "manual" }, issue(1), "todo", "todo")).toBe(true);
    // Also where it could not leave its group.
    expect(canMove({ group: "due", order: "manual" }, issue(1), "closed", "closed")).toBe(true);
  });

  it("gives a closed one no day", () => {
    expect(drag("due", "closed", "today")).toBe(false);
    expect(drag("due", "overdue", "today")).toBe(true);
    expect(drag("status", "closed", "todo")).toBe(true);
  });

  it("takes away its only label, but not one of several", () => {
    expect(drag("label", "bug", "none", ["bug"])).toBe(true);
    expect(drag("label", "bug", "none", ["bug", "idea"])).toBe(false);
    expect(drag("label", "bug", "plan", ["bug", "idea"])).toBe(true);
    expect(drag("project", "app", "none", ["bug", "idea"])).toBe(true);
  });
});
