import type { ChangeObjectiveInput, ChangeProjectInput, MilestoneInput } from "@company/shared";
import { Problem } from "../../platform/problem.ts";
import type { ProjectEvent, ProjectRow, ProjectValues } from "./projects.schemas.ts";

export const COLUMNS = {
  name: "name",
  summary: "summary",
  lead: "leadId",
  status: "status",
  start: "startOn",
  target: "targetOn",
} as const;

export type AnyChange = ChangeProjectInput | ChangeObjectiveInput;
export type Change<Property extends AnyChange["property"]> = Extract<
  AnyChange,
  { property: Property }
>;

/** A milestone with what it was and the values that it gets, or that goes. */
type MilestoneChange = { property: "milestone"; id: string } & (
  | { from: MilestoneInput | null; to: MilestoneInput }
  | { from: MilestoneInput; to: null }
);

/** What belongs to a project or an objective beside the values of its row. */
export type PartInput = Change<"milestone" | "link" | "unlink" | "project">;
export type ValueInput = Exclude<AnyChange, PartInput>;
export type ProjectPart = MilestoneChange | Change<"link" | "unlink" | "project">;

/** What a change takes. */
export interface ProjectPlan {
  row: ProjectRow;
  values: Partial<ProjectValues>;
  events: Array<ProjectEvent>;
  part: ProjectPart | null;
}

const isSame = (one: MilestoneInput | null, other: MilestoneInput | null) =>
  one?.name === other?.name && one?.dueOn === other?.dueOn;

/** What a milestone gets. Its name and its day are apart, so that two people can change one each. */
export function mergedMilestone(
  { milestones }: ProjectRow,
  { id, from, to }: Change<"milestone">,
): MilestoneChange | null {
  const now = milestones.find((milestone) => milestone.id === id) ?? null;
  if (isSame(now, to)) {
    return null;
  }
  if (!now || !from || !to) {
    if (!isSame(now, from)) {
      throw new Problem("changed_elsewhere");
    }
    const part = { property: "milestone", id } as const;
    return to ? { ...part, from: now, to } : now && { ...part, from: now, to };
  }
  const merged = { name: now.name, dueOn: now.dueOn };
  for (const field of ["name", "dueOn"] as const) {
    if (from[field] !== to[field] && now[field] !== to[field]) {
      if (now[field] !== from[field]) {
        throw new Problem("changed_elsewhere");
      }
      merged[field] = to[field];
    }
  }
  return isSame(now, merged) ? null : { property: "milestone", id, from: now, to: merged };
}

export const isPart = (input: AnyChange): input is PartInput =>
  input.property === "milestone" ||
  input.property === "link" ||
  input.property === "unlink" ||
  input.property === "project";

/** Whether a value is still to be saved. It is refused when it is neither what the caller saw nor the new one. */
export function isNew<Value>(now: Value, from: Value, to: Value): boolean {
  if (now !== to && now !== from) {
    throw new Problem("changed_elsewhere");
  }
  return now !== to;
}
