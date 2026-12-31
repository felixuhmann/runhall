import { describeClash, givenCustomerOf, uuid } from "@company/shared";
import type { Assignment, CustomerName, ProjectChoice } from "@company/shared";
import type { z } from "zod";
import { noCustomerCalled } from "../customers/by-name.rules.ts";
import { noProjectCalled, projectCalled } from "../projects/projects.text.ts";
import type { changeInput } from "./issues.schemas.ts";
import { clashIn, customerIn } from "./place.rules.ts";
import type { Place, PlaceFacts } from "./place.rules.ts";

/** The project and the milestone that a call names by their IDs, or why one is not there. */
export function assignmentCalled(
  projects: Array<ProjectChoice>,
  { project: given, milestone }: Pick<z.output<typeof changeInput>, "project" | "milestone">,
  now: Assignment,
): Assignment | string {
  const id = given === undefined ? now?.projectId : given;
  if (id === undefined || id === null) {
    return milestone ? "Only an issue in a project can have a milestone." : null;
  }
  const project = projectCalled(projects, id);
  if (!project) {
    return noProjectCalled(id);
  }
  if (milestone === undefined || milestone === null) {
    const isKept = milestone === undefined && project.id === now?.projectId;
    return { projectId: project.id, milestoneId: isKept ? now.milestoneId : null };
  }
  const found = projectCalled(project.milestones, milestone);
  return found
    ? { projectId: project.id, milestoneId: found.id }
    : `“${project.name}” has no milestone with the ID “${milestone}”. Read the project again.`;
}

/** The ID that a call gives, or null when it is none. */
export const idOfCustomer = (named: string | null | undefined) =>
  uuid.safeParse(named?.trim()).data ?? null;

/**
 * The customer that a call names by its ID, or why it cannot be that of an issue in this place. The
 * facts have to know the company with that ID.
 */
export function customerCalled(
  named: string | null | undefined,
  place: Pick<Place, "assignment" | "dealId">,
  { places, companies }: PlaceFacts,
): { companyId?: string | null } | string {
  if (named === undefined) {
    return {};
  }
  const company = companies.get(idOfCustomer(named) ?? "");
  if (named !== null && (!company || company.trashedAt)) {
    return noCustomerCalled(named, "company");
  }
  const companyId = company ? company.id : null;
  const given = givenCustomerOf(place, places);
  if (given === null || given.companyId === companyId) {
    return { companyId };
  }
  const { by, name } = given;
  const customer = companies.get(given.companyId)?.name ?? "another company";
  return `The ${by} “${name}” belongs to ${customer}, and so do all its issues. Change its customer with change_${by}, or take the issue out of the ${by}.`;
}

/**
 * Where a new issue goes, or why it cannot. What the call does not name comes from the parent: its
 * project first, then its deal, if that fits what the call does name, and its customer.
 */
export function placeOfNew(
  {
    assignment,
    deal,
    customer,
  }: {
    assignment: Assignment;
    /** Undefined when the call names none, and null when it wants none. */
    deal: CustomerName | null | undefined;
    customer: string | null | undefined;
  },
  parent: Place | null,
  facts: PlaceFacts,
) {
  const { deals } = facts.places;
  const inherited = deal === undefined && parent?.dealId ? deals.get(parent.dealId) : undefined;
  const isFitting =
    inherited &&
    !clashIn({ assignment, dealId: inherited.id }, facts) &&
    (customer === undefined || customer?.trim() === inherited.companyId);
  const chosen = isFitting ? inherited : (deal ?? null);
  const at = { assignment, dealId: chosen?.id ?? null };
  const clash = clashIn(at, facts);
  if (clash) {
    return describeClash(clash);
  }
  const called = customerCalled(customer, at, facts);
  if (typeof called === "string") {
    return called;
  }
  const own =
    called.companyId === undefined && parent ? customerIn(parent, facts)?.id : called.companyId;
  const place = {
    ...at,
    companyId: givenCustomerOf(at, facts.places) === null ? (own ?? null) : null,
  };
  return { place, deal: chosen, customer: customerIn(place, facts) };
}
