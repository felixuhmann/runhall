import type { ProjectStatus, WorkHealth } from "@company/shared";
import { describe, expect, it } from "vite-plus/test";
import { countOf, countProjects, milestoneStatus, percentOf, projectsIn } from "./progress.ts";

const ana = { userId: "ana", name: "Ana" };

describe("progress", () => {
  it("is 100 only when nothing is left", () => {
    expect(percentOf({ done: 0, of: 0 })).toBe(0);
    expect(percentOf({ done: 14, of: 24 })).toBe(58);
    expect(percentOf({ done: 199, of: 200 })).toBe(99);
    expect(percentOf({ done: 200, of: 200 })).toBe(100);
    expect(countOf({ done: 1, of: 1 }, "milestone")).toBe("1 of 1 milestone");
    expect(countOf({ done: 0, of: 0 }, "issue")).toBe("0 of 0 issues");
  });

  it("says when an objective has nothing to count", () => {
    expect(countProjects({ done: 2, of: 2 })).toBe("2 of 2 projects");
    expect(countProjects({ done: 0, of: 0 })).toBe("No projects to count");
  });

  it("shows a milestone as begun once one of its issues is done", () => {
    const beta = { id: "beta", name: "Beta", dueOn: "2027-01-05", isDone: false };
    expect(milestoneStatus({ ...beta, progress: { done: 0, of: 2 } })).toBe("planned");
    expect(milestoneStatus({ ...beta, progress: { done: 1, of: 2 } })).toBe("in_progress");
    // Only canceled ones are left in it.
    expect(milestoneStatus({ ...beta, isDone: true, progress: { done: 0, of: 0 } })).toBe(
      "completed",
    );
  });
});

const project = (id: string, status: ProjectStatus, health: WorkHealth | null) => ({
  kind: "project" as const,
  id,
  name: id,
  summary: null,
  lead: id === "off" ? ana : null,
  status,
  startOn: null,
  targetOn: null,
  company: null,
  latest: health && { health, by: { name: "Ana", face: null }, at: "2027-01-05T09:00:00.000Z" },
  issueCount: 0,
  progress: { done: 0, of: 0 },
  milestones: { done: 0, of: 0 },
});

describe("the views of projects", () => {
  const all = [
    project("silent", "in_progress", null),
    project("on", "in_progress", "on_track"),
    project("risk", "backlog", "at_risk"),
    project("off", "planned", "off_track"),
    project("completed", "completed", "off_track"),
    project("canceled", "canceled", "at_risk"),
  ];

  it("has open projects at risk or off track under At risk", () => {
    expect(projectsIn("at-risk", all, "ana").map(({ id }) => id)).toEqual(["risk", "off"]);
    expect(projectsIn("mine", all, "ana").map(({ id }) => id)).toEqual(["off"]);
    expect(projectsIn("all", all, "ana")).toHaveLength(6);
  });
});
