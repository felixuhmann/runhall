import { randomUUID } from "node:crypto";
import { isOpenProject } from "@company/shared";
import type {
  ChangeObjectiveInput,
  ChangeProjectInput,
  CreateProjectInput,
  MilestoneInput,
  Objective,
  ObjectiveSummary,
  PostUpdateInput,
  Project,
  ProjectKind,
  ProjectSummary,
  TrashedProject,
  WorkUpdate,
} from "@company/shared";
import { daysLeft } from "../domain/page.ts";
import { countProject, countProjects, projectEvent } from "../domain/project.ts";
import type { ProjectEvent, ProjectRow, ProjectValues } from "../domain/project.ts";
import { byPerson } from "../repositories/actor-records.ts";
import type { Signer } from "../repositories/actor-records.ts";
import type { WorkspaceRecords } from "../repositories/workspace-records.ts";
import { chosenCustomer } from "./customers.ts";
import { enter } from "./gate.ts";
import { Problem } from "./problem.ts";
import type { Actor, Runtime } from "./runtime.ts";

/** Which of the two an ID is of. */
export interface Named<Kind extends ProjectKind = ProjectKind> {
  kind: Kind;
  id: string;
}
interface Target<Kind extends ProjectKind = ProjectKind> extends Named<Kind> {
  workspaceId: string;
}
interface Described {
  project: Project;
  objective: Objective;
}

export const recordsOf = ({ projects, objectives }: WorkspaceRecords, kind: ProjectKind) =>
  kind === "project" ? projects : objectives;

const valuesOf = ({ id, name, summary, lead, status, startOn, targetOn, latest }: ProjectRow) => ({
  id,
  name,
  summary,
  lead,
  status,
  startOn,
  targetOn,
  latest: latest && { ...latest, at: new Date(latest.at).toISOString() },
});
function toProjectSummary(row: ProjectRow): ProjectSummary {
  const { milestoneDetails: _, ...counts } = countProject(row);
  return { kind: "project", ...valuesOf(row), company: row.company, ...counts };
}
const toObjectiveSummary = (row: ProjectRow): ObjectiveSummary => ({
  kind: "objective",
  ...valuesOf(row),
  progress: countProjects(row.projects),
});

const describeAs: {
  [Kind in ProjectKind]: (records: WorkspaceRecords, row: ProjectRow) => Promise<Described[Kind]>;
} = {
  project: async ({ projects }, row) => ({
    kind: "project",
    ...valuesOf(row),
    company: row.company,
    ...countProject(row),
    ...(await projects.links(row.id)),
    latest: (await projects.updates(row.id, 1))[0] ?? null,
    objectives: row.objectives,
    activity: await projects.activity(row.id),
  }),
  objective: async ({ projects, objectives }, row) => ({
    ...toObjectiveSummary(row),
    home: (await objectives.links(row.id)).home,
    latest: (await objectives.updates(row.id, 1))[0] ?? null,
    projects: (await projects.withIds(row.projects.map(({ id }) => id))).map(toProjectSummary),
    activity: await objectives.activity(row.id),
  }),
};

/** One in Trash gives the same answer as one that is missing. */
async function live(records: WorkspaceRecords, { kind, id }: Named): Promise<ProjectRow> {
  const row = await recordsOf(records, kind).find(id);
  if (!row || row.trashedAt) {
    throw new Problem("not_found");
  }
  return row;
}

const describeNow = async <Kind extends ProjectKind>(
  records: WorkspaceRecords,
  target: Named<Kind>,
): Promise<Described[Kind]> => describeAs[target.kind](records, await live(records, target));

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

export function listObjectives(
  { database }: Runtime,
  actor: Actor,
  workspaceId: string,
): Promise<Array<ObjectiveSummary>> {
  return enter(database, { userId: actor.id, workspaceId }, async ({ records }) =>
    (await records.objectives.live()).map(toObjectiveSummary),
  );
}

/** Of both kinds. */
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

export function readProject<Kind extends ProjectKind>(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, ...target }: Target<Kind>,
): Promise<Described[Kind]> {
  return enter(database, { userId: actor.id, workspaceId, isSnapshot: true }, ({ records }) =>
    describeNow(records, target),
  );
}

export function listUpdates(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, ...target }: Target,
): Promise<Array<WorkUpdate>> {
  return enter(
    database,
    { userId: actor.id, workspaceId, isSnapshot: true },
    async ({ records }) => {
      const { id } = await live(records, target);
      return recordsOf(records, target.kind).updates(id);
    },
  );
}

/** Needs either workspace lock, so that nobody chosen here can go in between. */
async function checkLead(records: WorkspaceRecords, userId: string | null) {
  if (userId !== null && !(await records.member(userId))) {
    throw new Problem("invalid");
  }
}

/**
 * Makes a project or an objective and the page that is its home, or finds what the same request made
 * before. It looks for that first, because the lead can have left since. Needs the workspace alone.
 */
export async function createWithHome<Kind extends ProjectKind>(
  records: WorkspaceRecords,
  by: Signer,
  kind: Kind,
  input: CreateProjectInput,
): Promise<Described[Kind]> {
  const projects = recordsOf(records, kind);
  const known = await projects.find(input.id);
  if (known && !known.trashedAt) {
    return describeAs[kind](records, known);
  }
  if (known) {
    throw new Problem("already_created");
  }
  if (!(await projects.create(input))) {
    throw new Problem("already_created");
  }
  await checkLead(records, input.leadId);
  await chosenCustomer(records, input.companyId);
  const pageId = randomUUID();
  await records.pages.create(by, { id: pageId, parentId: null, title: input.name, body: "" });
  await projects.addHome(input.id, pageId);
  await projects.record(by, input.id, { kind: "created", detail: {} });
  return describeNow(records, { kind, id: input.id });
}

export const createProject = <Kind extends ProjectKind>(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, kind }: Omit<Target<Kind>, "id">,
  input: CreateProjectInput,
): Promise<Described[Kind]> =>
  enter(database, alone(actor, workspaceId), ({ records }) =>
    createWithHome(records, byPerson(actor), kind, input),
  );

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
    const now = row.company?.id ?? null;
    if (now === to) {
      return null;
    }
    if (now !== from) {
      throw new Problem("changed_elsewhere");
    }
    const old = await records.projects.customer(row.id);
    const detail = {
      from: old && { id: old.id, name: old.name },
      to: await chosenCustomer(records, to),
    };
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
  if (isBack && row.leadId !== null && !(await records.member(row.leadId))) {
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

/**
 * Posts an update once. Of two requests with one ID the second finds the first, because it needs the
 * workspace alone. That is also why the newest update is the last one posted.
 */
export async function addUpdate(
  records: WorkspaceRecords,
  by: Signer,
  { kind, id }: Named,
  update: PostUpdateInput,
) {
  const projects = recordsOf(records, kind);
  const authorId = await projects.authorOfUpdate(id, update.id);
  if (authorId === undefined) {
    await projects.addUpdate(by, id, update);
  } else if (authorId !== by.id) {
    throw new Problem("already_created");
  }
}

export function postUpdate(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, ...target }: Target,
  update: PostUpdateInput,
): Promise<null> {
  return enter(database, alone(actor, workspaceId), async ({ records }) => {
    await live(records, target);
    await addUpdate(records, byPerson(actor), target, update);
    return null;
  });
}

/**
 * Doing either twice changes nothing the second time. Its issues and pages stay, and so do its
 * updates and what it serves.
 */
export async function setProjectTrashed(
  records: WorkspaceRecords,
  by: Signer,
  { kind, id }: Named,
  isTrashed: boolean,
) {
  const projects = recordsOf(records, kind);
  const row = await projects.find(id);
  if (!row) {
    throw new Problem("not_found");
  }
  if ((row.trashedAt !== null) !== isTrashed) {
    await projects.setTrashedAt(id, isTrashed ? new Date() : null);
    await projects.record(by, id, {
      kind: isTrashed ? "trashed" : "restored",
      detail: {},
    });
    if (!isTrashed) {
      await records.issues.followCustomer(by, id, await projects.customer(id));
    }
    await records.issues.touch(await projects.issueIds(id));
  }
}

export function trashProject(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, ...target }: Target,
): Promise<null> {
  return enter(database, alone(actor, workspaceId), async ({ records }) => {
    await setProjectTrashed(records, byPerson(actor), target, true);
    return null;
  });
}

export function restoreProject<Kind extends ProjectKind>(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, ...target }: Target<Kind>,
): Promise<Described[Kind]> {
  return enter(database, alone(actor, workspaceId), async ({ records }) => {
    await setProjectTrashed(records, byPerson(actor), target, false);
    return describeNow(records, target);
  });
}
