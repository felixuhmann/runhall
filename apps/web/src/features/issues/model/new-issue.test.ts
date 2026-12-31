import { expect, it } from "vite-plus/test";
import { looker, start } from "./issues.fixtures.ts";
import type { Known } from "./new-issue.ts";
import { stillThere } from "./new-issue.ts";

const project = {
  id: "app",
  name: "App",
  status: "in_progress" as const,
  leadId: null,
  companyId: "northstar",
  milestones: [{ id: "beta", name: "Beta" }],
};
const deal = { id: "spring", name: "Spring", companyId: "forma", state: "open" as const };
const known: Known = {
  labels: [{ id: "bug" }],
  projects: [project],
  members: [{ userId: looker.me }],
  deal: null,
  isDealGone: false,
  isCompanyGone: false,
};
const chosen = {
  ...start("all"),
  assigneeId: looker.me,
  labelIds: ["bug"],
  assignment: { projectId: "app", milestoneId: "beta" },
};

it("keeps every choice that is still there", () => {
  const { assigneeId, labelIds, assignment, dealId, companyId } = chosen;
  expect(stillThere(chosen, known)).toEqual({
    there: { assigneeId, labelIds, assignment, dealId, companyId },
    given: expect.objectContaining({ by: "project", companyId: "northstar" }),
    lost: "",
  });
});

it("lets go of what is gone and says so, but a label goes silently", () => {
  const { there, lost } = stillThere(chosen, { ...known, labels: [], projects: [], members: [] });
  expect(there).toMatchObject({ assigneeId: null, labelIds: [], assignment: null });
  expect(lost).toBe(
    "The assignee has left the workspace. Choose someone else, or create the issue without one. Someone moved the project to Trash. Choose another one, or create the issue without a project.",
  );
});

it("keeps the project whose milestone is gone", () => {
  const { there, lost } = stillThere(chosen, {
    ...known,
    projects: [{ ...project, milestones: [] }],
  });
  expect(there.assignment).toEqual({ projectId: "app", milestoneId: null });
  expect(lost).toBe(
    "Someone deleted the milestone. Choose another one, or create the issue without a milestone.",
  );
});

it("takes nobody for gone before the people are there", () => {
  const { there, lost } = stillThere(chosen, { ...known, members: undefined });
  expect(there.assigneeId).toBe(looker.me);
  expect(lost).toBe("");
});

it("has the customer of its deal, until that goes to Trash", () => {
  const followUp = { ...start("all"), dealId: "spring", companyId: "old" };
  expect(stillThere(followUp, { ...known, deal, isCompanyGone: true })).toMatchObject({
    there: { dealId: "spring", companyId: null },
    given: { by: "deal", companyId: "forma" },
    // The customer that was chosen would not count anyway.
    lost: "",
  });
  expect(stillThere(followUp, { ...known, isDealGone: true, isCompanyGone: true })).toMatchObject({
    there: { dealId: null, companyId: null },
    given: null,
    lost: "Someone moved the deal to Trash. Choose another one, or create the issue without a deal. Someone moved the customer to Trash. Choose another one, or create the issue without a customer.",
  });
});
