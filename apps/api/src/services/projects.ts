import { randomUUID } from "node:crypto";
import { isOpenProject } from "@company/shared";
import type {
  ChangeProjectInput,
  CreateProjectInput,
  MilestoneInput,
  Project,
  ProjectSummary,
  TrashedProject,
} from "@company/shared";
import { daysLeft } from "../domain/page.ts";
import { countProject, projectEvent } from "../domain/project.ts";
import type { ProjectEvent, ProjectValues } from "../domain/project.ts";
import { byPerson } from "../repositories/actor-records.ts";
import type { Signer } from "../repositories/actor-records.ts";
import type { WorkspaceRecords } from "../repositories/workspace-records.ts";
import { enter } from "./gate.ts";
import type { Entry } from "./gate.ts";
import { Problem } from "./problem.ts";
import type { Actor, Runtime } from "./runtime.ts";

interface Target {
  workspaceId: string;
  projectId: string;
}

export type ProjectRow = NonNullable<Awaited<ReturnType<WorkspaceRecords["projects"]["find"]>>>;

const valuesOf = ({ id, name, summary, lead, status, startOn, targetOn }: ProjectRow) => ({
  id,
  name,
  summary,
  lead,
  status,
  startOn,
  targetOn,
});
function toProjectSummary(row: ProjectRow): ProjectSummary {
  const { milestoneDetails: _, ...counts } = countProject(row);
  return { ...valuesOf(row), ...counts };
}

const describeProject = async (
  { projects }: WorkspaceRecords,
  row: ProjectRow,
): Promise<Project> => ({
  ...valuesOf(row),
  ...countProject(row),
  ...(await projects.links(row.id)),
  activity: await projects.activity(row.id),
});

/** A project in Trash gives the same answer as one that is missing. */
async function liveProject({ projects }: WorkspaceRecords, id: string): Promise<ProjectRow> {
  const row = await projects.find(id);
  if (!row || row.trashedAt) {
    throw new Problem("not_found");
  }
  return row;
}

const describeNow = async (records: WorkspaceRecords, id: string) =>
  describeProject(records, await liveProject(records, id));

/**
 * Whoever changes an issue shares the workspace. So with it alone, no issue gets a project or a
 * milestone while that goes, and nobody leaves while they become the lead.
 */
const alone = (actor: Actor, workspaceId: string) =>
  ({ userId: actor.id, workspaceId, lock: true }) as const;

export function listProjects(
  { database }: Runtime,
  actor: Actor,
  workspaceId: string,
): Promise<Array<ProjectSummary>> {
  return enter(database, { userId: actor.id, workspaceId }, async ({ records }) =>
    (await records.projects.live()).map(toProjectSummary),
  );
}

export function listTrashedProjects(
  { database }: Runtime,
  actor: Actor,
  workspaceId: string,
): Promise<Array<TrashedProject>> {
  return enter(database, { userId: actor.id, workspaceId }, async ({ records }) =>
    (await records.projects.trashed()).map(({ trashedAt, ...project }) => ({
      ...project,
      daysLeft: daysLeft(trashedAt),
    })),
  );
}

export function readProject(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, projectId }: Target,
): Promise<Project> {
  return enter(database, { userId: actor.id, workspaceId, isSnapshot: true }, ({ records }) =>
    describeNow(records, projectId),
  );
}

/** Needs either workspace lock, so that nobody chosen here can go in between. */
async function checkLead(records: WorkspaceRecords, userId: string | null) {
  if (userId !== null && !(await records.member(userId))) {
    throw new Problem("invalid");
  }
}

/**
 * Makes a project and the page that is its home, or finds what the same request made before. It
 * looks for that first, because the lead can have left since. Needs the workspace alone.
 */
export async function createWithHome(
  records: WorkspaceRecords,
  by: Signer,
  input: CreateProjectInput,
): Promise<Project> {
  const { projects, pages } = records;
  const known = await projects.find(input.id);
  if (known && !known.trashedAt) {
    return describeProject(records, known);
  }
  if (known) {
    throw new Problem("already_created");
  }
  if (!(await projects.create(input))) {
    throw new Problem("already_created");
  }
  await checkLead(records, input.leadId);
  const pageId = randomUUID();
  await pages.create(by, { id: pageId, parentId: null, title: input.name, body: "" });
  await projects.addHome(input.id, pageId);
  await projects.record(by, input.id, { kind: "created", detail: {} });
  return describeNow(records, input.id);
}

export const createProject = (
  { database }: Runtime,
  actor: Actor,
  workspaceId: string,
  input: CreateProjectInput,
): Promise<Project> =>
  enter(database, alone(actor, workspaceId), ({ records }) =>
    createWithHome(records, byPerson(actor), input),
  );

const COLUMNS = {
  name: "name",
  summary: "summary",
  lead: "leadId",
  status: "status",
  start: "startOn",
  target: "targetOn",
} as const;

type Change<Property extends ChangeProjectInput["property"]> = Extract<
  ChangeProjectInput,
  { property: Property }
>;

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
  part: MilestoneChange | Change<"link" | "unlink"> | null;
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

/**
 * What it takes to change a project, or null when it is so already. It writes nothing. What is no
 * longer as the caller saw it is refused. Needs the workspace alone and the row as it is then.
 */
export async function planProjectChange(
  records: WorkspaceRecords,
  row: ProjectRow,
  input: ChangeProjectInput,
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
  if (isBack && row.leadId !== null && !(await records.member(row.leadId))) {
    values.leadId = null;
    events.push({ kind: "lead_left", detail: { userId: row.leadId } });
  }
  return { row, values, events, part: null };
}

export async function saveProjectChange(
  { projects }: WorkspaceRecords,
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
}

export function changeProject(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, projectId }: Target,
  input: ChangeProjectInput,
): Promise<Project> {
  return enter(database, alone(actor, workspaceId), async ({ records }) => {
    const row = await liveProject(records, projectId);
    const plan = await planProjectChange(records, row, input);
    if (plan) {
      await saveProjectChange(records, byPerson(actor), plan);
    }
    return describeNow(records, projectId);
  });
}

/** Doing either twice changes nothing the second time. Its issues stay, and so do its pages. */
async function setTrashed(
  { records: { projects, issues } }: Entry,
  actor: Actor,
  id: string,
  isTrashed: boolean,
) {
  const row = await projects.find(id);
  if (!row) {
    throw new Problem("not_found");
  }
  if ((row.trashedAt !== null) !== isTrashed) {
    await projects.setTrashedAt(id, isTrashed ? new Date() : null);
    await projects.record(byPerson(actor), id, {
      kind: isTrashed ? "trashed" : "restored",
      detail: {},
    });
    await issues.touch(await projects.issueIds(id));
  }
}

export function trashProject(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, projectId }: Target,
): Promise<null> {
  return enter(database, alone(actor, workspaceId), async (entry) => {
    await setTrashed(entry, actor, projectId, true);
    return null;
  });
}

export function restoreProject(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, projectId }: Target,
): Promise<Project> {
  return enter(database, alone(actor, workspaceId), async (entry) => {
    await setTrashed(entry, actor, projectId, false);
    return describeNow(entry.records, projectId);
  });
}
