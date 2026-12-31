import { randomUUID } from "node:crypto";
import type {
  CreateProjectInput,
  Objective,
  ObjectiveSummary,
  PostUpdateInput,
  Project,
  ProjectKind,
  ProjectSummary,
  TrashedProject,
  WorkUpdate,
} from "@company/shared";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { byPerson } from "../../database/actors.ts";
import type { Signer } from "../../database/actors.ts";
import { enter } from "../../database/gate.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { Problem } from "../../platform/problem.ts";
import { chosenCustomer } from "../customers/customers.service.ts";
import { daysLeft } from "../workspaces/trash.rules.ts";
import { countProject, countProjects } from "./projects.rules.ts";
import type { ProjectRow } from "./projects.rules.ts";

/** Which of the two an ID is of. */
interface Named<Kind extends ProjectKind = ProjectKind> {
  kind: Kind;
  id: string;
}
export interface Target<Kind extends ProjectKind = ProjectKind> extends Named<Kind> {
  workspaceId: string;
}
export interface Described {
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
  project: async ({ projects, deals }, row) => ({
    kind: "project",
    ...valuesOf(row),
    company: row.company,
    ...countProject(row),
    ...(await projects.links(row.id)),
    latest: (await projects.updates(row.id, 1))[0] ?? null,
    objectives: row.objectives,
    deals: await deals.ofProject(row.id),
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
export async function live(records: WorkspaceRecords, { kind, id }: Named): Promise<ProjectRow> {
  const row = await recordsOf(records, kind).find(id);
  if (!row || row.trashedAt) {
    throw new Problem("not_found");
  }
  return row;
}

export const describeNow = async <Kind extends ProjectKind>(
  records: WorkspaceRecords,
  target: Named<Kind>,
): Promise<Described[Kind]> => describeAs[target.kind](records, await live(records, target));

/**
 * Whoever changes an issue shares the workspace. So with it alone, no issue gets a project or a
 * milestone while that goes, and nobody leaves while they become the lead.
 */
export const alone = (actor: Actor, workspaceId: string) =>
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
export async function checkLead(records: WorkspaceRecords, userId: string | null) {
  if (userId !== null && !(await records.members.find(userId))) {
    throw new Problem("invalid");
  }
}

/**
 * Makes a project or an objective and the page that is its home, with `body`, or finds what the same request made
 * before. It looks for that first, because the lead can have left since. Needs the workspace alone.
 */
export async function createWithHome<Kind extends ProjectKind>(
  records: WorkspaceRecords,
  by: Signer,
  kind: Kind,
  input: CreateProjectInput,
  body = "",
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
  await records.pages.create(by, { id: pageId, parentId: null, title: input.name, body });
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
