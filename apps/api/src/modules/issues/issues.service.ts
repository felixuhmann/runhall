import { byId } from "@company/shared";
import type { Issue, IssueSummary, Places, ProjectChoice, TrashedIssue } from "@company/shared";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { byPerson } from "../../database/actors.ts";
import type { Signer } from "../../database/actors.ts";
import { enter } from "../../database/gate.ts";
import type { Entry } from "../../database/gate.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { Problem } from "../../platform/problem.ts";
import { daysLeft } from "../workspaces/trash.rules.ts";
import { customerIn } from "./place.rules.ts";
import type { Place, PlaceFacts } from "./place.rules.ts";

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

const idsIn = (ids: Array<string | null | undefined>) => new Set(ids.flatMap((id) => id ?? []));

/** What gives an issue in one of these places its customer: all projects, and of the deals theirs. */
export async function placesAmong(
  { deals }: WorkspaceRecords,
  projects: Array<ProjectChoice>,
  candidates: Array<Pick<Place, "dealId">>,
): Promise<Places> {
  const known = [];
  for (const id of idsIn(candidates.map(({ dealId }) => dealId))) {
    known.push((await deals.choice(id)) ?? []);
  }
  return { projects: byId(projects), deals: byId(known.flat()) };
}

/** What is there of these places, with every company that can count as the customer in one of them. */
export async function placeFacts(
  records: WorkspaceRecords,
  projects: Array<ProjectChoice>,
  candidates: Array<Place>,
): Promise<PlaceFacts> {
  const places = await placesAmong(records, projects, candidates);
  const ids = idsIn([
    ...candidates.flatMap(({ assignment, companyId }) => [
      companyId,
      places.projects.get(assignment?.projectId ?? "")?.companyId,
    ]),
    ...[...places.deals.values()].map(({ companyId }) => companyId),
  ]);
  const companies = ids.size > 0 ? await records.companies.named([...ids]) : [];
  return { projects, places, companies: byId(companies) };
}

export async function describeIssue(
  { records }: Pick<Entry, "records">,
  row: IssueRow,
): Promise<Issue> {
  const projects = await records.projects.choices();
  const facts = await placeFacts(records, projects, [row]);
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
    deal: [...facts.places.deals.values()][0] ?? null,
    customer: customerIn(row, facts),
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

export function readIssue(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, number }: Target,
): Promise<Issue> {
  return enter(database, { userId: actor.id, workspaceId, isSnapshot: true }, (entry) =>
    describeNow(entry, number),
  );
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
