import { isOpenProject } from "@company/shared";
import type { ChangeObjectiveInput, ChangeProjectInput, ProjectKind } from "@company/shared";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { byPerson } from "../../database/actors.ts";
import type { Signer } from "../../database/actors.ts";
import { enter } from "../../database/gate.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { Problem } from "../../platform/problem.ts";
import { chosenCustomer } from "../customers/customers.service.ts";
import { COLUMNS, isNew, isPart, mergedMilestone } from "./change.rules.ts";
import type {
  AnyChange,
  Change,
  PartInput,
  ProjectPart,
  ProjectPlan,
  ValueInput,
} from "./change.rules.ts";
import { projectEvent } from "./projects.schemas.ts";
import type { ProjectEvent, ProjectRow } from "./projects.schemas.ts";
import { checkLead, alone, live, recordsOf, describeNow } from "./projects.service.ts";
import type { Target, Described } from "./projects.service.ts";

/** Whether the project has this link already. Only what whoever acts can open can be linked. */
async function isLinked(
  { projects, pages }: WorkspaceRecords,
  row: ProjectRow,
  { to }: Change<"link">,
): Promise<boolean> {
  if (to.kind === "page") {
    const page = await pages.find(to.pageId);
    if (!page || page.trashedAt) {
      throw new Problem("invalid");
    }
    return (await projects.ofPage(to.pageId)).some(({ id }) => id === row.id);
  }
  const { links } = await projects.links(row.id);
  const known = links.find((link) => link.kind === "web" && link.url === to.url);
  if (known && known.title !== to.title) {
    throw new Problem("changed_elsewhere");
  }
  return known !== undefined;
}

/** Whether it is as asked already. Only a project that is not in Trash can be added or removed. */
async function isAsAsked(
  { projects }: WorkspaceRecords,
  row: ProjectRow,
  { projectId, isServed }: Change<"project">,
): Promise<boolean> {
  const project = await projects.find(projectId);
  if (!project || project.trashedAt) {
    throw new Problem("invalid");
  }
  return row.projects.some(({ id }) => id === projectId) === isServed;
}

/** The part of a change that is no value of the row, or null when it is so already. */
async function plannedPart(
  records: WorkspaceRecords,
  row: ProjectRow,
  input: PartInput,
): Promise<ProjectPart | null> {
  switch (input.property) {
    case "milestone":
      return mergedMilestone(row, input);
    case "link":
      return (await isLinked(records, row, input)) ? null : input;
    case "unlink": {
      const { links } = await records.projects.links(row.id);
      return links.some(({ id }) => id === input.id) ? input : null;
    }
    case "project":
      return (await isAsAsked(records, row, input)) ? null : input;
  }
}

/** The new value of a property with its line in the activity, or null when it is so already. */
async function plannedValue(
  records: WorkspaceRecords,
  row: ProjectRow,
  input: ValueInput,
): Promise<Pick<ProjectPlan, "values" | "events"> | null> {
  if (input.property === "customer") {
    const { from, to } = input;
    if (!isNew(row.company?.id ?? null, from, to)) {
      return null;
    }
    const detail = { from: row.company, to: await chosenCustomer(records, to) };
    return { values: { companyId: to }, events: [{ kind: "customer", detail }] };
  }
  const { property: kind, from, to } = input;
  const column = COLUMNS[kind];
  if (!isNew(row[column], from, to)) {
    return null;
  }
  if (kind === "lead") {
    await checkLead(records, to);
  }
  const values: ProjectPlan["values"] = { [column]: to };
  const events: Array<ProjectEvent> = [projectEvent.parse({ kind, detail: { from, to } })];
  // Someone who left keeps closed projects. One that opens again needs somebody who is there.
  const isBack = kind === "status" && isOpenProject(to) && !isOpenProject(from);
  if (isBack && row.leadId !== null && !(await records.members.find(row.leadId))) {
    values.leadId = null;
    events.push({ kind: "lead_left", detail: { userId: row.leadId } });
  }
  return { values, events };
}

/**
 * What it takes to change a project or an objective, or null when it is so already. It writes
 * nothing. What is no longer as the caller saw it is refused. Needs the workspace alone and the row as
 * it is then.
 */
export async function planProjectChange(
  records: WorkspaceRecords,
  row: ProjectRow,
  input: AnyChange,
): Promise<ProjectPlan | null> {
  if (isPart(input)) {
    const part = await plannedPart(records, row, input);
    return part && { row, values: {}, events: [], part };
  }
  const value = await plannedValue(records, row, input);
  return value && { row, ...value, part: null };
}

export async function saveProjectChange(
  projects: WorkspaceRecords["projects"],
  by: Signer,
  { row: { id, name }, values, events, part }: ProjectPlan,
) {
  if (Object.keys(values).length > 0) {
    await projects.change(id, values);
  }
  for (const event of events) {
    await projects.record(by, id, event);
  }
  if (part?.property === "milestone") {
    await (part.to
      ? projects.saveMilestone(id, part.id, part.to)
      : projects.deleteMilestone(by, { id, name }, { id: part.id, name: part.from.name }));
  }
  if (part?.property === "link") {
    await projects.addLink(id, part.to);
  }
  if (part?.property === "unlink") {
    await projects.removeLink(id, part.id);
  }
  if (part?.property === "project") {
    await projects.setServed(id, part.projectId, part.isServed);
  }
}

interface ChangeOf {
  project: ChangeProjectInput;
  objective: ChangeObjectiveInput;
}
export function changeProject<Kind extends ProjectKind>(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, ...target }: Target<Kind>,
  input: ChangeOf[Kind],
): Promise<Described[Kind]> {
  return enter(database, alone(actor, workspaceId), async ({ records }) => {
    const plan = await planProjectChange(records, await live(records, target), input);
    if (plan) {
      await saveProjectChange(recordsOf(records, target.kind), byPerson(actor), plan);
    }
    return describeNow(records, target);
  });
}
