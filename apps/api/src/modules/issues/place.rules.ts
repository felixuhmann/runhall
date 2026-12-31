import { clashOf, customerOf, givenCustomerOf, isSameAssignment } from "@company/shared";
import type {
  Assignment,
  Clash,
  CustomerName,
  IssueSummary,
  Placement,
  Places,
  ProjectChoice,
} from "@company/shared";
import { Problem } from "../../platform/problem.ts";
import type { WorkEvent } from "./activity.schemas.ts";

/** The project, the deal and the customer that is set on an issue. */
export type Place = Pick<IssueSummary, "assignment" | "dealId" | "companyId">;

/** What the workspace has of the places that an issue is in or can get. */
export interface PlaceFacts {
  projects: Array<ProjectChoice>;
  /** All projects, and the deals of these places. */
  places: Places;
  /** Every company that can count as the customer in one of these places, also in Trash. */
  companies: ReadonlyMap<string, CustomerName & { trashedAt: Date | null }>;
}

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

export const placeIds = (place: Placement) =>
  place ? [place.project.id, ...(place.milestone ? [place.milestone.id] : [])] : [];

function dealNamed({ places }: PlaceFacts, id: string | null): CustomerName | null {
  const deal = id === null ? null : places.deals.get(id);
  if (deal === undefined) {
    throw new Problem("invalid");
  }
  return deal && { id: deal.id, name: deal.name };
}

/** The customer that counts for an issue in this place. */
export function customerIn(place: Place, { places, companies }: PlaceFacts): CustomerName | null {
  const company = companies.get(customerOf(place, places) ?? "");
  return company && !company.trashedAt ? { id: company.id, name: company.name } : null;
}

/** Why an issue cannot have both this project and this deal, or null when it can. */
export function clashIn(
  place: Pick<Place, "assignment" | "dealId">,
  { places, companies }: PlaceFacts,
): Clash | null {
  const clash = clashOf(place, places);
  const named = ({ name, companyId }: { name: string; companyId: string }) => ({
    name,
    customer: companies.get(companyId)?.name ?? "",
  });
  return clash && { project: named(clash.project), deal: named(clash.deal) };
}

function refuseClash(place: Place, facts: PlaceFacts) {
  const clash = clashIn(place, facts);
  if (clash) {
    throw new Problem("two_customers", { clash });
  }
}

/** Whether the project or the deal decides who the customer is. Then nobody can set another one. */
function isGiven(place: Place, { places }: PlaceFacts, wished: string | null | undefined) {
  const given = givenCustomerOf(place, places);
  if (given !== null && wished !== undefined && wished !== given.companyId) {
    throw new Problem("customer_given");
  }
  return given !== null;
}

function checkCompany({ companies }: PlaceFacts, id: string | null) {
  const company = id === null ? null : companies.get(id);
  if (company === undefined || company?.trashedAt) {
    throw new Problem("invalid");
  }
}

/** What is set as the customer of a new issue here: nothing where its project or its deal gives one. */
export function customerOfNew(place: Place, facts: PlaceFacts): string | null {
  placementOf(facts.projects, place.assignment);
  dealNamed(facts, place.dealId);
  refuseClash(place, facts);
  const companyId = isGiven(place, facts, place.companyId ?? undefined) ? null : place.companyId;
  checkCompany(facts, companyId);
  return companyId;
}

/**
 * What a change does to the project, the deal and the customer of an issue. Only `wished` changes the
 * customer that is set on it, and only where that counts. The event says when the customer that people
 * see is another one afterwards, also because of another project or deal. Whoever changes neither of
 * these two is not stopped by a customer that one of them got since.
 */
export function changedPlace(
  now: Place,
  { assignment, dealId }: Pick<Place, "assignment" | "dealId">,
  wished: string | null | undefined,
  facts: PlaceFacts,
): { values: Partial<Place>; events: Array<WorkEvent> } {
  const values: Partial<Place> = {};
  const events: Array<WorkEvent> = [];
  if (!isSameAssignment(assignment, now.assignment)) {
    const from = placementOf(facts.projects, now.assignment);
    const to = placementOf(facts.projects, assignment);
    events.push({ kind: "project", detail: { from, to } });
    values.assignment = assignment;
  }
  const isOtherDeal = dealId !== now.dealId;
  if (isOtherDeal) {
    const [from, to] = [dealNamed(facts, now.dealId), dealNamed(facts, dealId)];
    events.push({ kind: "deal", detail: { from, to } });
    values.dealId = dealId;
  }
  const next = { ...now, assignment, dealId };
  if (isOtherDeal || assignment?.projectId !== now.assignment?.projectId) {
    refuseClash(next, facts);
  }
  if (!isGiven(next, facts, wished) && wished !== undefined && wished !== now.companyId) {
    checkCompany(facts, wished);
    next.companyId = wished;
    values.companyId = wished;
  }
  const [from, to] = [customerIn(now, facts), customerIn(next, facts)];
  if (from?.id !== to?.id) {
    events.push({ kind: "customer", detail: { from, to } });
  }
  return { values, events };
}
