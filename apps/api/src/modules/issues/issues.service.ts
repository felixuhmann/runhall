import { byId, clashOf, customerOf } from "@company/shared";
import type {
  Assignment,
  Clash,
  CustomerName,
  Issue,
  IssueSide,
  IssueSummary,
  Placement,
  Places,
  ProjectChoice,
  TrashedIssue,
} from "@company/shared";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { byPerson } from "../../database/actors.ts";
import type { Signer } from "../../database/actors.ts";
import { enter } from "../../database/gate.ts";
import type { Entry } from "../../database/gate.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { Problem } from "../../platform/problem.ts";
import { daysLeft } from "../workspaces/trash.rules.ts";
import { relationAt, sideAt } from "./activity.rules.ts";
import type { Relation } from "./activity.rules.ts";

export interface Target {
  workspaceId: string;
  number: number;
}

export type IssueRow = NonNullable<Awaited<ReturnType<WorkspaceRecords["issues"]["find"]>>>;
type SummaryRow = Awaited<ReturnType<WorkspaceRecords["issues"]["changed"]>>["rows"][number];

export const toSummary = ({
  id,
  number,
  title,
  status,
  priority,
  assignee,
  agentId,
  dueOn,
  parent,
  pointsTo,
  labelIds,
  assignment,
  dealId,
  companyId,
  position,
}: SummaryRow): IssueSummary => ({
  id,
  number,
  title,
  status,
  priority,
  assignee,
  agentId,
  dueOn,
  parent,
  pointsTo,
  labelIds,
  assignment,
  dealId,
  companyId,
  position,
});

/** What gives an issue its customer: all projects, and of the deals only these. */
export async function placesAmong(
  { deals }: WorkspaceRecords,
  projects: Array<ProjectChoice>,
  dealIds: Array<string | null>,
): Promise<Places> {
  const known = [];
  for (const id of new Set(dealIds)) {
    known.push((id !== null && (await deals.choice(id))) || []);
  }
  return { projects: byId(projects), deals: byId(known.flat()) };
}

/** The customer that counts for an issue. Its deal has to be among the places. */
export async function customerNow(
  { companies }: WorkspaceRecords,
  issue: Pick<IssueSummary, "assignment" | "dealId" | "companyId">,
  places: Places,
): Promise<CustomerName | null> {
  const id = customerOf(issue, places);
  const company = id === null ? undefined : await companies.find(id);
  return company && !company.trashedAt ? { id: company.id, name: company.name } : null;
}

/** Why an issue cannot have both this project and this deal, or null when it can. */
export async function clashNow(
  { companies }: WorkspaceRecords,
  issue: Pick<IssueSummary, "assignment" | "dealId">,
  places: Places,
): Promise<Clash | null> {
  const clash = clashOf(issue, places);
  if (!clash) {
    return null;
  }
  const named = async ({ name, companyId }: (typeof clash)["project"]) => ({
    name,
    customer: (await companies.find(companyId))?.name ?? "",
  });
  return { project: await named(clash.project), deal: await named(clash.deal) };
}

export async function describeIssue(
  { records }: Pick<Entry, "records">,
  row: IssueRow,
): Promise<Issue> {
  const projects = await records.projects.choices();
  const places = await placesAmong(records, projects, [row.dealId]);
  return {
    ...toSummary(row),
    agent: row.agent,
    threads: await records.threads.workOn({ kind: "issue", number: row.number }),
    body: row.body,
    revision: row.revision,
    lastEdit: {
      by: { name: row.savedBy, face: row.savedByFace },
      at: row.savedAt.toISOString(),
    },
    labels: await records.labels.all(),
    projects,
    deal: [...places.deals.values()][0] ?? null,
    customer: await customerNow(records, row, places),
    activity: await records.workEvents.activity(row.id),
    relations: await records.relations.list(row.number),
    news: row.news,
    following: row.follower?.following ?? false,
    seen: row.follower?.seen ?? null,
  };
}

/** An issue in Trash gives the same answer as one that is missing. */
export async function liveIssue({ records }: Entry, number: number): Promise<IssueRow> {
  const row = await records.issues.find({ number });
  if (!row || row.trashedAt) {
    throw new Problem("not_found");
  }
  return row;
}

export const describeNow = async (entry: Entry, number: number) =>
  describeIssue(entry, await liveIssue(entry, number));

/** Needs either workspace lock, so that nobody chosen here can go in between. */
export async function checkAssignee(records: WorkspaceRecords, userId: string) {
  if (!(await records.members.find(userId))) {
    throw new Problem("invalid");
  }
}

/** Needs either workspace lock, so that no label chosen here can be deleted in between. */
export async function checkLabels(records: WorkspaceRecords, ids: Array<string>) {
  const known = new Set((await records.labels.all()).map(({ id }) => id));
  if (!ids.every((id) => known.has(id))) {
    throw new Problem("invalid");
  }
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

/** The other issue of a relation has to be there, and not in Trash. */
export async function checkOther({ issues }: WorkspaceRecords, number: number) {
  const other = await issues.find({ number });
  if (!other || other.trashedAt) {
    throw new Problem("invalid");
  }
}

/** Adds or removes a relation and says so on both issues, except on one that is about to be purged. */
export async function saveRelation(
  { issues, relations, workEvents }: WorkspaceRecords,
  by: Signer,
  relation: Relation,
  added: boolean,
) {
  await (added ? relations.relate(relation) : relations.unrelate(relation));
  const { source, target } = relation;
  for (const [number, other] of [
    [source, target],
    [target, source],
  ] as const) {
    const id = await issues.idOf(number);
    if (id) {
      const detail = { side: sideAt(number, relation), number: other, added };
      await workEvents.record(by, id, { kind: "relation", detail });
      if (number === source) {
        await issues.touch([id]);
      }
    }
  }
}

export function readIssue(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, number }: Target,
): Promise<Issue> {
  return enter(database, { userId: actor.id, workspaceId, isSnapshot: true }, (entry) =>
    describeNow(entry, number),
  );
}

export const originalOf = ({ pointsTo }: IssueRow) =>
  pointsTo.find(({ kind }) => kind === "duplicate")?.number ?? null;

/**
 * Whether a new relation would lead an issue back to itself. Needs the workspace alone: two changes
 * that each look fine can close a loop together, also when they have no issue in common.
 */
export function closesLoop(
  { relations }: WorkspaceRecords,
  number: number,
  side: IssueSide,
  other: number,
) {
  const { source, kind, target } = relationAt(number, side, other);
  return relations.leads(kind, target, source);
}

/** Doing either twice changes nothing the second time. */
export async function setIssueTrashed(
  { issues, workEvents }: WorkspaceRecords,
  by: Signer,
  number: number,
  isTrashed: boolean,
) {
  await issues.lock(number);
  const row = await issues.find({ number });
  if (!row) {
    throw new Problem("not_found");
  }
  if ((row.trashedAt !== null) !== isTrashed) {
    await issues.setTrashedAt(row.id, isTrashed ? new Date() : null);
    await workEvents.record(by, row.id, {
      kind: isTrashed ? "trashed" : "restored",
      detail: {},
    });
  }
}

export function trashIssue(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, number }: Target,
): Promise<null> {
  return enter(database, { userId: actor.id, workspaceId, lock: "shared" }, async ({ records }) => {
    await setIssueTrashed(records, byPerson(actor), number, true);
    return null;
  });
}

export function restoreIssue(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, number }: Target,
): Promise<Issue> {
  return enter(database, { userId: actor.id, workspaceId, lock: "shared" }, async (entry) => {
    await setIssueTrashed(entry.records, byPerson(actor), number, false);
    return describeNow(entry, number);
  });
}

export function listTrashedIssues(
  { database }: Runtime,
  actor: Actor,
  workspaceId: string,
): Promise<Array<TrashedIssue>> {
  return enter(database, { userId: actor.id, workspaceId }, async ({ records }) =>
    (await records.issues.trashed()).map(({ trashedAt, ...issue }) => ({
      ...issue,
      daysLeft: daysLeft(trashedAt),
    })),
  );
}
