import { SEARCH_LIMIT, isOpen, readIssueKey } from "@company/shared";
import type {
  ChangeIssueInput,
  CreateIssueInput,
  Issue,
  IssueList,
  IssueMatch,
  IssueSummary,
  SavePageInput,
  TrashedIssue,
} from "@company/shared";
import { daysLeft, nextRevision } from "../domain/page.ts";
import { snippetOf } from "../domain/search.ts";
import type { Reader as ThreadReader } from "../repositories/database.ts";
import type { Wanted } from "../repositories/passages.ts";
import type { WorkspaceRecords } from "../repositories/workspace-records.ts";
import { enter, enterAs } from "./gate.ts";
import type { Entry } from "./gate.ts";
import { Problem } from "./problem.ts";
import type { Actor, Runtime } from "./runtime.ts";

interface Target {
  workspaceId: string;
  number: number;
}

type IssueRow = NonNullable<Awaited<ReturnType<WorkspaceRecords["issues"]["find"]>>>;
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

const describe = async ({ records }: Entry, row: IssueRow): Promise<Issue> => ({
  ...toSummary(row),
  body: row.body,
  revision: row.revision,
  lastEdit: {
    by: { name: row.savedBy, face: row.savedByFace },
    at: row.savedAt.toISOString(),
  },
  activity: await records.issues.activity(row.id),
});

/** An issue in Trash gives the same answer as one that is missing. */
async function liveIssue({ records }: Entry, number: number): Promise<IssueRow> {
  const row = await records.issues.find({ number });
  if (!row || row.trashedAt) {
    throw new Problem("not_found");
  }
  return row;
}

const describeNow = async (entry: Entry, number: number) =>
  describe(entry, await liveIssue(entry, number));

/** What a person or an agent that reads in a thread finds. FOR-12 puts that issue first. */
export function searchIssues(
  { database }: Runtime,
  reader: ThreadReader,
  workspaceId: string,
  query: string,
  wanted: Wanted,
  length: number,
): Promise<Array<IssueMatch>> {
  return enterAs(database, workspaceId, reader, async ({ records: { issues }, workspace }) => {
    const key = readIssueKey(query);
    const isKey = key?.prefix === workspace.issuePrefix || query.trim().startsWith("#");
    const named = key && isKey ? await issues.find({ number: key.number }) : null;
    const exact = named?.trashedAt ? null : named;
    const found = (await issues.search(wanted, SEARCH_LIMIT)).map((row) => ({
      ...toSummary(row),
      snippet: snippetOf(row.text, row.found, length),
      isExact: row.id === exact?.id,
    }));
    if (!exact) {
      return found;
    }
    const first = found.find(({ isExact }) => isExact) ?? {
      ...toSummary(exact),
      snippet: snippetOf(exact.body, [], length),
      isExact: true,
    };
    return [first, ...found.filter(({ isExact }) => !isExact)].slice(0, SEARCH_LIMIT);
  });
}

/** Needs either workspace lock, so that nobody chosen here can go in between. */
async function checkAssignee(records: WorkspaceRecords, userId: string | null) {
  if (userId !== null && !(await records.member(userId))) {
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
    async ({ records }) => {
      const { cursor, rows } = await records.issues.changed(since);
      return {
        cursor,
        all: since === null,
        issues: rows.filter(({ trashedAt }) => !trashedAt).map(toSummary),
        gone: rows.filter(({ trashedAt }) => trashedAt).map(({ id }) => id),
      };
    },
  );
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
      return describe(entry, known);
    }
    await checkAssignee(entry.records, input.assigneeId);
    return describeNow(entry, await issues.create(actor.id, input));
  });
}

export function readIssue(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, number }: Target,
): Promise<Issue> {
  return enter(database, { userId: actor.id, workspaceId }, (entry) => describeNow(entry, number));
}

export function saveIssueText(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, number }: Target,
  { title, body, baseRevision }: SavePageInput,
): Promise<Issue> {
  return enter(database, { userId: actor.id, workspaceId, lock: "shared" }, async (entry) => {
    const { issues } = entry.records;
    await issues.lock(number);
    const row = await liveIssue(entry, number);
    if (row.title === title && row.body === body) {
      return describe(entry, row);
    }
    if (row.revision !== baseRevision) {
      throw new Problem("changed_elsewhere");
    }
    const { next, replaces } = nextRevision({ ...row, runId: null }, { id: actor.id, runId: null });
    await issues.addRevision(actor.id, { issueId: row.id, ...next, title, body });
    if (replaces !== null) {
      await issues.deleteRevision(row.id, replaces);
    }
    return describeNow(entry, number);
  });
}

const COLUMNS = {
  status: "status",
  priority: "priority",
  assignee: "assigneeId",
  due: "dueOn",
} as const;

/**
 * Compares and writes one property. Needs the lock of the issue and its row as it is under that lock,
 * so of two changes to one property the second sees the first. The value and its line in the activity
 * are saved together or not at all.
 */
async function applyChange(
  records: WorkspaceRecords,
  actor: Actor,
  row: IssueRow,
  { property, from, to }: ChangeIssueInput,
) {
  const column = COLUMNS[property];
  if (row[column] === to) {
    return;
  }
  if (row[column] !== from) {
    throw new Problem("changed_elsewhere");
  }
  if (property === "assignee") {
    await checkAssignee(records, to);
  }
  await records.issues.change(row.id, { [column]: to });
  await records.issues.record(actor.id, row.id, { kind: property, detail: { from, to } });
  if (property === "status" && isOpen(to) && !isOpen(from)) {
    await releaseFormer(records, actor, row);
  }
}

export function changeIssue(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, number }: Target,
  input: ChangeIssueInput,
): Promise<Issue> {
  return enter(database, { userId: actor.id, workspaceId, lock: "shared" }, async (entry) => {
    await entry.records.issues.lock(number);
    await applyChange(entry.records, actor, await liveIssue(entry, number), input);
    return describeNow(entry, number);
  });
}

/** Someone who left keeps closed issues. One that opens again needs somebody who is there. */
async function releaseFormer(
  records: WorkspaceRecords,
  actor: Actor,
  { id, assigneeId: userId }: IssueRow,
) {
  if (userId !== null && !(await records.member(userId))) {
    await records.issues.change(id, { assigneeId: null });
    await records.issues.record(actor.id, id, { kind: "assignee_left", detail: { userId } });
  }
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
    await issues.record(actor.id, row.id, {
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
