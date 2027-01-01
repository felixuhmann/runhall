import { isOpenProject } from "@company/shared";
import type { Milestone, Progress, ProjectStatus, ProjectSummary } from "@company/shared";
import type { ProjectView } from "./address.ts";

const isAtRisk = ({ status, latest }: ProjectSummary) =>
  isOpenProject(status) && latest !== null && latest.health !== "on_track";

/** Those of a view. `mine` are the ones that this person leads. */
export function projectsIn(view: ProjectView, projects: Array<ProjectSummary>, userId: string) {
  switch (view) {
    case "mine":
      return projects.filter(({ lead }) => lead?.userId === userId);
    case "at-risk":
      return projects.filter(isAtRisk);
    default:
      return projects;
  }
}

/** Rounded down, so that 100 means that nothing is left. */
export const percentOf = ({ done, of }: Progress) => (of === 0 ? 0 : Math.floor((done / of) * 100));
export const countOf = ({ done, of }: Progress, one: string) =>
  `${done} of ${of} ${of === 1 ? one : `${one}s`}`;

/** How many projects of an objective are completed. */
export const countProjects = (progress: Progress) =>
  progress.of === 0 ? "No projects to count" : countOf(progress, "project");

/** Where a milestone stands, in the words and the picture of a project. */
export function milestoneStatus({ isDone, progress }: Milestone): ProjectStatus {
  if (isDone) {
    return "completed";
  }
  return progress.done > 0 ? "in_progress" : "planned";
}
