import { isOpen, isOpenProject, progressOf, projectStatus } from "@company/shared";
import type { Progress, ProjectStatus } from "@company/shared";
import type { CountedProject } from "./projects.schemas.ts";

export const OPEN_PROJECT_STATUSES = projectStatus.options.filter(isOpenProject);

/** Of an objective. A project that was canceled is not in the way. */
export function countProjects(projects: Array<{ status: ProjectStatus }>): Progress {
  const counted = projects.filter(({ status }) => status !== "canceled");
  return {
    done: counted.filter(({ status }) => status === "completed").length,
    of: counted.length,
  };
}

/** Closing the last issue finishes a milestone. Nothing finishes a project but a person or an agent. */
export function countProject({ milestones, issues }: CountedProject) {
  const milestoneDetails = milestones.map((milestone) => {
    const own = issues.filter(({ milestoneId }) => milestoneId === milestone.id);
    return {
      ...milestone,
      progress: progressOf(own),
      isDone: own.length > 0 && !own.some(({ status }) => isOpen(status)),
    };
  });
  return {
    issueCount: issues.length,
    progress: progressOf(issues),
    milestones: {
      done: milestoneDetails.filter(({ isDone }) => isDone).length,
      of: milestones.length,
    },
    milestoneDetails,
  };
}
