import type { Clash } from "../problem.ts";
import type { ProjectChoice } from "../projects/project.ts";
import type { DealChoice } from "./issue.ts";
import type { IssueSummary } from "./status.ts";

type Placed = Pick<IssueSummary, "assignment" | "dealId">;
/** The projects and deals that are not in Trash, by their ID. They say who the customer of an issue is. */
export interface Places {
  projects: ReadonlyMap<string, Pick<ProjectChoice, "name" | "companyId">>;
  deals: ReadonlyMap<string, DealChoice>;
}
/** The customer that an issue has whatever is set on it, and what gives it. Null when its own one counts. */
export function givenCustomerOf(
  { assignment: place, dealId }: Placed,
  { projects, deals }: Places,
) {
  const project = place && projects.get(place.projectId);
  if (project?.companyId) {
    return { by: "project" as const, name: project.name, companyId: project.companyId };
  }
  const deal = dealId === null ? undefined : deals.get(dealId);
  return deal ? { by: "deal" as const, name: deal.name, companyId: deal.companyId } : null;
}
/**
 * The customer of an issue is that of its project. Without one there it is that of its deal, and
 * without a deal the one that somebody set on the issue. What is in Trash gives none until it is
 * restored.
 */
export const customerOf = (issue: Placed & Pick<IssueSummary, "companyId">, places: Places) =>
  givenCustomerOf(issue, places)?.companyId ?? issue.companyId;
/** The project and the deal of an issue when they belong to two customers. Nobody can put it there. */
export function clashOf({ assignment: place, dealId }: Placed, { projects, deals }: Places) {
  const project = place && projects.get(place.projectId);
  const deal = dealId === null ? undefined : deals.get(dealId);
  return project?.companyId && deal && project.companyId !== deal.companyId
    ? { project: { name: project.name, companyId: project.companyId }, deal }
    : null;
}
const describeOwners = ({ project, deal }: Clash) =>
  `The project ${project.name} belongs to ${project.customer} and the deal ${deal.name} to ${deal.customer}`;
export const describeClash = (clash: Clash) =>
  `${describeOwners(clash)}, so an issue cannot be in both.`;
/** Why a deal cannot have the project. */
export const describeDealClash = (clash: Clash) =>
  `${describeOwners(clash)}, so they do not go together.`;
