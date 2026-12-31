import { byId, givenCustomerOf } from "@company/shared";
import type { DealChoice, Label, Member, ProjectChoice } from "@company/shared";
import type { IssueStart } from "./start.ts";

/** What this window knows while someone writes an issue. */
export interface Known {
  labels: Array<Pick<Label, "id">>;
  projects: Array<ProjectChoice>;
  /** Undefined until they are there. */
  members: Array<Pick<Member, "userId">> | undefined;
  /** The chosen one, unless it is gone or the deals have not loaded. */
  deal: DealChoice | null;
  isDealGone: boolean;
  isCompanyGone: boolean;
}

/**
 * What of the choices is still there, because others go on working while someone writes. `given` is
 * the customer of the project or the deal, which goes before one that was chosen.
 */
export function stillThere(chosen: IssueStart, known: Known) {
  const { members, deal, isDealGone, isCompanyGone } = known;
  const hasLeft =
    chosen.assigneeId !== null &&
    members?.every(({ userId }) => userId !== chosen.assigneeId) === true;
  const project = known.projects.find(({ id }) => id === chosen.assignment?.projectId);
  const milestone = project?.milestones.find(({ id }) => id === chosen.assignment?.milestoneId);
  const there = {
    assigneeId: hasLeft ? null : chosen.assigneeId,
    labelIds: chosen.labelIds.filter((label) => known.labels.some(({ id }) => id === label)),
    assignment: project ? { projectId: project.id, milestoneId: milestone?.id ?? null } : null,
    dealId: isDealGone ? null : chosen.dealId,
    companyId: isCompanyGone ? null : chosen.companyId,
  };
  const given = givenCustomerOf(there, {
    projects: byId(known.projects),
    deals: byId(deal ? [deal] : []),
  });
  const lost: Array<string> = [];
  if (hasLeft) {
    lost.push(
      "The assignee has left the workspace. Choose someone else, or create the issue without one.",
    );
  }
  if (chosen.assignment && !project) {
    lost.push(
      "Someone moved the project to Trash. Choose another one, or create the issue without a project.",
    );
  } else if (chosen.assignment?.milestoneId && !milestone) {
    lost.push(
      "Someone deleted the milestone. Choose another one, or create the issue without a milestone.",
    );
  }
  if (isDealGone) {
    lost.push(
      "Someone moved the deal to Trash. Choose another one, or create the issue without a deal.",
    );
  }
  if (isCompanyGone && given === null) {
    lost.push(
      "Someone moved the customer to Trash. Choose another one, or create the issue without a customer.",
    );
  }
  return { there, given, lost: lost.join(" ") };
}
