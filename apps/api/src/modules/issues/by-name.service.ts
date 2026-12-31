import { givenCustomerOf, issueKey, readIssueKey, uuid } from "@company/shared";
import type { Assignment, IssueSummary, Places, ProjectChoice } from "@company/shared";
import type { z } from "zod";
import type { WorkspaceRecords } from "../../database/records.ts";
import { noCustomerCalled } from "../customers/by-name.rules.ts";
import { noProjectCalled, projectCalled } from "../projects/projects.text.ts";
import type { changeInput } from "./issues.schemas.ts";

/** The number in a key. Only an issue can be meant here, so a number is enough. */
export const issueNumberIn = (key: string, prefix: string) =>
  readIssueKey(/^\d+$/u.test(key.trim()) ? `#${key.trim()}` : key, prefix);

/** The issue with this key, or why there is none. */
export async function issueCalled(
  { issues, workspaces }: WorkspaceRecords,
  name: string,
  lock = false,
) {
  const prefix = await workspaces.prefix();
  const number = issueNumberIn(name, prefix);
  if (number === null) {
    return `“${name}” is not a key. Name the issue like ${issueKey(prefix, 12)}, or look with find_issues.`;
  }
  if (lock) {
    await issues.lock(number);
  }
  const row = await issues.find({ number });
  return row && !row.trashedAt
    ? { ...row, key: issueKey(prefix, number) }
    : `There is no issue ${issueKey(prefix, number)}. It may be in Trash.`;
}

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

/** The customer that a call names by its ID, or why it cannot be that of an issue in this place. */
export async function customerCalled(
  { companies }: WorkspaceRecords,
  named: string | null | undefined,
  place: Pick<IssueSummary, "assignment" | "dealId">,
  places: Places,
): Promise<{ companyId?: string | null } | string> {
  if (named === undefined) {
    return {};
  }
  const { data: id } = uuid.safeParse(named?.trim());
  const company = id && (await companies.find(id));
  if (named !== null && (!company || company.trashedAt)) {
    return noCustomerCalled(named, "company");
  }
  const companyId = company ? company.id : null;
  const given = givenCustomerOf(place, places);
  if (given === null || given.companyId === companyId) {
    return { companyId };
  }
  const { by, name } = given;
  const customer = (await companies.find(given.companyId))?.name ?? "another company";
  return `The ${by} “${name}” belongs to ${customer}, and so do all its issues. Change its customer with change_${by}, or take the issue out of the ${by}.`;
}

/** The deal that a call names by its ID, or why it is not there. */
export async function dealCalled({ deals }: WorkspaceRecords, named: string | null | undefined) {
  if (named === null || named === undefined) {
    return null;
  }
  const { data: id } = uuid.safeParse(named.trim());
  return (id && (await deals.choice(id))) || noCustomerCalled(named, "deal");
}
