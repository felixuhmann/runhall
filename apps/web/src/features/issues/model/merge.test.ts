import { describe, expect, it } from "vite-plus/test";
import { issueViews, readAddress } from "./address.ts";
import { issue, answer } from "./issues.fixtures.ts";
import { mergeIssues, sinceOf } from "./merge.ts";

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
