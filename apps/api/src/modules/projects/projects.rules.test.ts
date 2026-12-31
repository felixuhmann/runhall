import type { IssueStatus } from "@company/shared";
import { expect, it } from "vite-plus/test";
import { countProject } from "./projects.rules.ts";

const milestone = (id: string) => ({ id, name: id, dueOn: "2027-01-05" });
const issues = (milestoneId: string | null, ...statuses: Array<IssueStatus>) =>
  statuses.map((status) => ({ milestoneId, status }));

it("counts issues and milestones apart, and leaves out what is canceled or a duplicate", () => {
  const counted = countProject({
    milestones: ["Beta", "Launch", "Later"].map(milestone),
    issues: [...issues("Beta", "done", "canceled"), ...issues("Launch", "in_review", "duplicate")],
  });
  expect(counted).toMatchObject({
    issueCount: 4,
    progress: { done: 1, of: 2 },
    milestones: { done: 1, of: 3 },
    milestoneDetails: [
      { id: "Beta", progress: { done: 1, of: 1 }, isDone: true },
      { id: "Launch", progress: { done: 0, of: 1 }, isDone: false },
      { id: "Later", progress: { done: 0, of: 0 }, isDone: false },
    ],
  });
});

const isDone = (...statuses: Array<IssueStatus>) =>
  countProject({ milestones: [milestone("Beta")], issues: issues("Beta", ...statuses) })
    .milestoneDetails[0]?.isDone;

it("finishes a milestone once none of its issues is open, also when all were canceled", () => {
  expect(isDone("canceled", "canceled")).toBe(true);
  expect(isDone("done", "backlog")).toBe(false);
  expect(isDone()).toBe(false);
});

it("counts the issues without a milestone for the project alone", () => {
  expect(
    countProject({ milestones: [milestone("Beta")], issues: issues(null, "done", "todo") }),
  ).toMatchObject({ issueCount: 2, progress: { done: 1, of: 2 }, milestones: { done: 0, of: 1 } });
});
