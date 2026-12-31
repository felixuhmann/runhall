import type { Placement } from "@company/shared";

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
