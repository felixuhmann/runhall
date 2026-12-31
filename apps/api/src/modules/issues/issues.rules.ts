import type { Placement, Assignment, ProjectChoice } from "@company/shared";
import { Problem } from "../../platform/problem.ts";

/** What stands before the numbers of a new workspace: the first letters of its name. */
export function prefixFor(name: string): string {
  const letters = name
    .replaceAll(/[^A-Za-z]/gu, "")
    .slice(0, 3)
    .toUpperCase();
  return letters.length < 2 ? "ISS" : letters;
}

export const COLUMNS = {
  status: "status",
  priority: "priority",
  assignee: "assigneeId",
  agent: "agentId",
  due: "dueOn",
  parent: "parent",
  deal: "dealId",
  customer: "companyId",
} as const;

export const placeIds = (place: Placement) =>
  place ? [place.project.id, ...(place.milestone ? [place.milestone.id] : [])] : [];

/**
 * The names of a project and a milestone. The project cannot be in Trash and has that milestone.
 * Needs either workspace lock, so that neither can go in between.
 */
export function placementOf(projects: Array<ProjectChoice>, assignment: Assignment): Placement {
  if (!assignment) {
    return null;
  }
  const project = projects.find(({ id }) => id === assignment.projectId);
  const milestone = project?.milestones.find(({ id }) => id === assignment.milestoneId) ?? null;
  if (!project || (assignment.milestoneId !== null && !milestone)) {
    throw new Problem("invalid");
  }
  return { project: { id: project.id, name: project.name }, milestone };
}
