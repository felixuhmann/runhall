import { SEARCH_LIMIT, isOpen, readIssueKey } from "@company/shared";
import type {
  ChangeIssueInput,
  CreateIssueInput,
  Issue,
  IssueList,
  IssueMatch,
  IssueSummary,
  PageTextInput,
  SavePageInput,
  TrashedIssue,
} from "@company/shared";
import { workEvent } from "../domain/issue.ts";
import type { WorkEvent } from "../domain/issue.ts";
import { daysLeft, nextRevision } from "../domain/page.ts";
import { snippetOf } from "../domain/search.ts";
import { byPerson } from "../repositories/actor-records.ts";
import type { Signer } from "../repositories/actor-records.ts";
import type { Reader as ThreadReader } from "../repositories/database.ts";
import type { Wanted } from "../repositories/passages.ts";
import type { WorkspaceRecords } from "../repositories/workspace-records.ts";
import { enter, enterAs } from "./gate.ts";
import type { Entry } from "./gate.ts";
import { Problem } from "./problem.ts";
import type { Actor, Runtime } from "./runtime.ts";

export interface Target {
  workspaceId: string;
  number: number;
}

export type IssueRow = NonNullable<Awaited<ReturnType<WorkspaceRecords["issues"]["find"]>>>;
type SummaryRow = Awaited<ReturnType<WorkspaceRecords["issues"]["changed"]>>["rows"][number];

const toSummary = ({
  id,
  number,
  title,
  status,
  priority,
  assignee,
  dueOn,
}: SummaryRow): IssueSummary => ({ id, number, title, status, priority, assignee, dueOn });

const describeIssue = async (
  { records }: Pick<Entry, "records">,
  row: IssueRow,
): Promise<Issue> => ({
  ...toSummary(row),
  body: row.body,
  revision: row.revision,
  lastEdit: {
    by: { name: row.savedBy, face: row.savedByFace },
    at: row.savedAt.toISOString(),
  },
  activity: await records.issues.activity(row.id),
  news: row.news,
  following: row.follower?.following ?? false,
  seen: row.follower?.seen ?? null,
});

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

/** What a person or an agent that reads in a thread finds. FOR-12 puts that issue first. */
export function searchIssues(
  { database }: Runtime,
  reader: ThreadReader,
  workspaceId: string,
  query: string,
  wanted: Wanted,
  length: number,
): Promise<{ issuePrefix: string; issues: Array<IssueMatch> }> {
  return enterAs(database, workspaceId, reader, async ({ records: { issues }, workspace }) => {
    const { issuePrefix } = workspace;
    const number = readIssueKey(query, issuePrefix);
    const named = number === null ? null : await issues.find({ number });
    const exact = named?.trashedAt ? null : named;
    const found = (await issues.search(wanted, SEARCH_LIMIT)).map((row) => ({
      ...toSummary(row),
      snippet: snippetOf(row.text, row.found, length),
      isExact: row.id === exact?.id,
    }));
    if (!exact) {
      return { issuePrefix, issues: found };
    }
    const first = found.find(({ isExact }) => isExact) ?? {
      ...toSummary(exact),
      snippet: snippetOf(exact.body, [], length),
      isExact: true,
    };
    const others = found.filter(({ isExact }) => !isExact);
    return { issuePrefix, issues: [first, ...others].slice(0, SEARCH_LIMIT) };
  });
}

/** Needs either workspace lock, so that nobody chosen here can go in between. */
async function checkAssignee(records: WorkspaceRecords, userId: string) {
  if (!(await records.member(userId))) {
    throw new Problem("invalid");
  }
}

export function listIssues(
  { database }: Runtime,
  actor: Actor,
  workspaceId: string,
  since: string | null,
): Promise<IssueList> {
  return enter(
    database,
    { userId: actor.id, workspaceId, isSnapshot: true },
    async ({ records, workspace: { issuePrefix } }) => {
      const { cursor, rows } = await records.issues.changed(since);
      return {
        cursor,
        all: since === null,
        issuePrefix,
        issues: rows.filter(({ trashedAt }) => !trashedAt).map(toSummary),
        gone: rows.filter(({ trashedAt }) => trashedAt).map(({ id }) => id),
      };
    },
  );
}

/** Needs the lock on the counter. Whoever creates an issue follows it, and an assignment is news. */
export async function openIssue(
  records: WorkspaceRecords,
  by: Signer,
  input: CreateIssueInput,
): Promise<number> {
  const { id, assigneeId } = input;
  const number = await records.issues.create(by, input);
  await records.comments.follow(id, [by.id], 0);
  if (assigneeId !== null && assigneeId !== by.id) {
    await recordChange(records, by, id, {
      kind: "assignee",
      detail: { from: null, to: assigneeId },
    });
  }
  return number;
}

/**
 * Takes the counter before it looks for the ID. So of two requests with one ID the second finds the
 * issue, and a request that fails gives its number back.
 */
export function createIssue(
  { database }: Runtime,
  actor: Actor,
  workspaceId: string,
  input: CreateIssueInput,
): Promise<Issue> {
  return enter(database, { userId: actor.id, workspaceId, lock: "shared" }, async (entry) => {
    const { issues } = entry.records;
    await issues.lockCounter();
    const known = await issues.find({ id: input.id });
    if (known?.trashedAt) {
      throw new Problem("already_created");
    }
    if (known) {
      return describeIssue(entry, known);
    }
    if (input.assigneeId !== null) {
      await checkAssignee(entry.records, input.assigneeId);
    }
    return describeNow(entry, await openIssue(entry.records, byPerson(actor), input));
  });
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

const COLUMNS = {
  status: "status",
  priority: "priority",
  assignee: "assigneeId",
  due: "dueOn",
} as const;
const PROPERTIES = ["status", "priority", "assignee", "due"] as const;

type Wished = Partial<
  PageTextInput & Pick<CreateIssueInput, "status" | "priority" | "assigneeId" | "dueOn">
>;

/**
 * What it takes to give an issue these values. It writes nothing, and what is so already is no
 * change. Needs the lock of the issue and its row as it is under that lock, so of two changes the
 * second sees the first. A new assignee has to be a member.
 */
export async function plannedChange(records: WorkspaceRecords, row: IssueRow, wished: Wished) {
  const { title, body, status, priority, assigneeId, dueOn } = { ...row, ...wished };
  const values = { status, priority, assigneeId, dueOn };
  const events: Array<WorkEvent> = PROPERTIES.flatMap((kind) => {
    const [from, to] = [row[COLUMNS[kind]], values[COLUMNS[kind]]];
    return from === to ? [] : [workEvent.parse({ kind, detail: { from, to } })];
  });
  // Someone who left keeps closed issues. One that opens again needs somebody who is there.
  const isBack = isOpen(status) && !isOpen(row.status);
  if (isBack && assigneeId !== null && !(await records.member(assigneeId))) {
    values.assigneeId = null;
    events.push({ kind: "assignee_left", detail: { userId: assigneeId } });
  }
  const text = title === row.title && body === row.body ? null : { title, body };
  return { row, values, events, text, isChange: events.length > 0 || text !== null };
}
type PlannedChange = Awaited<ReturnType<typeof plannedChange>>;

/**
 * Adds a change to the activity. An assignment and closing are news, and whoever is assigned follows
 * the issue from then on. Needs the lock of the issue.
 */
async function recordChange(
  { issues, comments }: WorkspaceRecords,
  by: Signer,
  issueId: string,
  event: WorkEvent,
) {
  const assigneeId = event.kind === "assignee" ? event.detail.to : null;
  const isClosed = event.kind === "status" && isOpen(event.detail.from) && !isOpen(event.detail.to);
  if (assigneeId === null && !isClosed) {
    await issues.record(by, issueId, event);
    return;
  }
  const position = await comments.nextNews(issueId);
  await issues.record(by, issueId, event, position);
  if (assigneeId !== null) {
    await comments.follow(issueId, [assigneeId], position - 1);
  }
}

/** The values and their lines in the activity are saved together or not at all. */
export async function savePlannedChange(
  records: WorkspaceRecords,
  by: Signer,
  { row, values, events, text }: PlannedChange,
) {
  const { issues } = records;
  if (events.length > 0) {
    await issues.change(row.id, values);
  }
  for (const event of events) {
    await recordChange(records, by, row.id, event);
  }
  if (text) {
    const { next, replaces } = nextRevision(row, by);
    await issues.addRevision(by, { issueId: row.id, ...next, ...text });
    if (replaces !== null) {
      await issues.deleteRevision(row.id, replaces);
    }
  }
}

/** For a person, who changes what they saw. `isStale` says that it is not so any more. */
function changeAsSeen(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, number }: Target,
  wished: Wished,
  isStale: (row: IssueRow) => boolean,
): Promise<Issue> {
  return enter(database, { userId: actor.id, workspaceId, lock: "shared" }, async (entry) => {
    const { records } = entry;
    await records.issues.lock(number);
    const row = await liveIssue(entry, number);
    const plan = await plannedChange(records, row, wished);
    if (!plan.isChange) {
      return describeIssue(entry, row);
    }
    if (isStale(row)) {
      throw new Problem("changed_elsewhere");
    }
    if (wished.assigneeId) {
      await checkAssignee(records, wished.assigneeId);
    }
    await savePlannedChange(records, byPerson(actor), plan);
    return describeNow(entry, number);
  });
}

export const saveIssueText = (
  runtime: Runtime,
  actor: Actor,
  target: Target,
  { title, body, baseRevision }: SavePageInput,
) =>
  changeAsSeen(
    runtime,
    actor,
    target,
    { title, body },
    ({ revision }) => revision !== baseRevision,
  );

export function changeIssue(
  runtime: Runtime,
  actor: Actor,
  target: Target,
  { property, from, to }: ChangeIssueInput,
) {
  const column = COLUMNS[property];
  return changeAsSeen(runtime, actor, target, { [column]: to }, (row) => row[column] !== from);
}

/** Doing either twice changes nothing the second time. */
async function setTrashed({ records }: Entry, actor: Actor, number: number, isTrashed: boolean) {
  const { issues } = records;
  await issues.lock(number);
  const row = await issues.find({ number });
  if (!row) {
    throw new Problem("not_found");
  }
  if ((row.trashedAt !== null) !== isTrashed) {
    await issues.setTrashedAt(row.id, isTrashed ? new Date() : null);
    await issues.record(byPerson(actor), row.id, {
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
  return enter(database, { userId: actor.id, workspaceId, lock: "shared" }, async (entry) => {
    await setTrashed(entry, actor, number, true);
    return null;
  });
}

export function restoreIssue(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, number }: Target,
): Promise<Issue> {
  return enter(database, { userId: actor.id, workspaceId, lock: "shared" }, async (entry) => {
    await setTrashed(entry, actor, number, false);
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
