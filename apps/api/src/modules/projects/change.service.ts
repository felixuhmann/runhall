import { isOpenProject } from "@company/shared";
import type {
  ChangeObjectiveInput,
  ChangeProjectInput,
  MilestoneInput,
  ProjectKind,
} from "@company/shared";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { byPerson } from "../../database/actors.ts";
import type { Signer } from "../../database/actors.ts";
import { enter } from "../../database/gate.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { Problem } from "../../platform/problem.ts";
import { chosenCustomer } from "../customers/customers.service.ts";
import { projectEvent } from "./projects.schemas.ts";
import type { ProjectEvent, ProjectRow, ProjectValues } from "./projects.schemas.ts";
import { checkLead, alone, live, recordsOf, describeNow } from "./projects.service.ts";
import type { Target, Described } from "./projects.service.ts";

const COLUMNS = {
  name: "name",
  summary: "summary",
  lead: "leadId",
  status: "status",
  start: "startOn",
  target: "targetOn",
} as const;

type AnyChange = ChangeProjectInput | ChangeObjectiveInput;
type Change<Property extends AnyChange["property"]> = Extract<AnyChange, { property: Property }>;

/** A milestone with what it was and the values that it gets, or that goes. */
type MilestoneChange = { property: "milestone"; id: string } & (
  | { from: MilestoneInput | null; to: MilestoneInput }
  | { from: MilestoneInput; to: null }
);

/** What a change takes. */
export interface ProjectPlan {
  row: ProjectRow;
  values: Partial<ProjectValues>;
  events: Array<ProjectEvent>;
  part: MilestoneChange | Change<"link" | "unlink" | "project"> | null;
}

const isSame = (one: MilestoneInput | null, other: MilestoneInput | null) =>
  one?.name === other?.name && one?.dueOn === other?.dueOn;

/** What a milestone gets. Its name and its day are apart, so that two people can change one each. */
function mergedMilestone(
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
  const withPart = (part: ProjectPlan["part"]) => part && { row, values: {}, events: [], part };
  if (input.property === "milestone") {
    return withPart(mergedMilestone(row, input));
  }
  if (input.property === "link") {
    return withPart((await isLinked(records, row, input)) ? null : input);
  }
  if (input.property === "unlink") {
    const { links } = await records.projects.links(row.id);
    return withPart(links.some(({ id }) => id === input.id) ? input : null);
  }
  if (input.property === "project") {
    return withPart((await isAsAsked(records, row, input)) ? null : input);
  }
  if (input.property === "customer") {
    const { from, to } = input;
    const old = row.company;
    const now = old?.id ?? null;
    if (now === to) {
      return null;
    }
    if (now !== from) {
      throw new Problem("changed_elsewhere");
    }
    const detail = { from: old, to: await chosenCustomer(records, to) };
    return { row, values: { companyId: to }, events: [{ kind: "customer", detail }], part: null };
  }
  const { property: kind, from, to } = input;
  const column = COLUMNS[kind];
  const now = row[column];
  if (now === to) {
    return null;
  }
  if (now !== from) {
    throw new Problem("changed_elsewhere");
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
  return { row, values, events, part: null };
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
