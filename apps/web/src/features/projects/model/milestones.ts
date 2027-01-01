import { milestoneInput } from "@company/shared";
import type { MilestoneInput, Project } from "@company/shared";

/** `start` is what someone saw when they opened the dialog, or null for a new one. */
export interface OpenMilestone<Start = MilestoneInput | null> {
  id: string;
  start: Start;
}

/** What someone can change about a milestone. */
export const valuesOf = ({ name, dueOn }: MilestoneInput): MilestoneInput => ({ name, dueOn });

/** How a milestone stands now, or null when it is gone. */
export function milestoneIn(
  project: Pick<Project, "milestoneDetails"> | undefined,
  wanted: string,
): MilestoneInput | null {
  const found = project?.milestoneDetails.find(({ id }) => id === wanted);
  return found ? valuesOf(found) : null;
}

/** What is wrong with a milestone, by its box. Without a problem `data` can be sent. */
export function readMilestone(values: MilestoneInput) {
  const { data, error } = milestoneInput.safeParse(values);
  const problems: Partial<MilestoneInput> = {};
  const name = error?.issues.find(({ path }) => path[0] === "name")?.message;
  if (name) {
    problems.name = name;
  }
  if (error?.issues.some(({ path }) => path[0] === "dueOn")) {
    problems.dueOn = "Choose a day.";
  }
  return { data, problems };
}
