import { isOpen } from "@company/shared";
import type {
  ChangeIssueInput,
  CreateIssueInput,
  Issue,
  IssueList,
  IssueSummary,
  SavePageInput,
  TrashedIssue,
} from "@company/shared";
import { daysLeft, nextRevision } from "../domain/page.ts";
import { edgeAt, sideAt } from "../domain/issue.ts";
import type { Edge } from "../domain/issue.ts";
import type { WorkspaceRecords } from "../repositories/workspace-records.ts";
import { enter } from "./gate.ts";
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
  parent,
  links,
}: SummaryRow): IssueSummary => ({
  id,
  number,
  title,
  status,
  priority,
  assignee,
  dueOn,
  parent,
  links,
});

const describe = async ({ records }: Entry, row: IssueRow): Promise<Issue> => ({
  ...toSummary(row),
  body: row.body,
  revision: row.revision,
  lastEdit: {
    by: { name: row.savedBy, face: row.savedByFace },
    at: row.savedAt.toISOString(),
  },
  activity: await records.issues.activity(row.id),
  related: await records.issues.related(row.number),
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
  describe(entry, await liveIssue(entry, number));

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
 * issue, and a request that fails gives its number back. The parent is locked before the counter,
 * because nobody waits for an issue while others wait for a number. No loop is possible, because
 * nothing points to a new issue.
 */
export function createIssue(
  { database }: Runtime,
  actor: Actor,
  workspaceId: string,
  input: CreateIssueInput,
): Promise<Issue> {
  return enter(database, { userId: actor.id, workspaceId, lock: "shared" }, async (entry) => {
    const { issues, comments } = entry.records;
    if (input.parent !== null) {
      await issues.lock(input.parent);
    }
    await issues.lockCounter();
    const known = await issues.find({ id: input.id });
    if (known?.trashedAt) {
      throw new Problem("already_created");
    }
    if (known) {
      return describe(entry, known);
    }
    await checkAssignee(entry.records, input.assigneeId);
    if (input.parent !== null) {
      await checkOther(entry.records, input.parent);
    }
    const number = await issues.create(actor.id, input);
    await comments.follow(input.id, [actor.id], 0);
    if (input.assigneeId !== null && input.assigneeId !== actor.id) {
      await recordChange(entry.records, actor, input.id, {
        property: "assignee",
        from: null,
        to: input.assigneeId,
      });
    }
    if (input.parent !== null) {
      await saveEdge(entry.records, actor, parentOf(number, input.parent), true);
    }
    return describeNow(entry, number);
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

/** What an issue is linked to has to be there, and not in Trash. */
async function checkOther({ issues }: WorkspaceRecords, number: number) {
  const other = await issues.find({ number });
  if (!other || other.trashedAt) {
    throw new Problem("invalid");
  }
}

const parentOf = (number: number, parent: number): Edge => ({
  source: number,
  kind: "parent",
  target: parent,
});

/**
 * Adds or removes a relation and says so on both issues, except on one that is about to be purged.
 * Needs the lock of both.
 */
async function saveEdge({ issues }: WorkspaceRecords, actor: Actor, edge: Edge, added: boolean) {
  await (added ? issues.relate(edge) : issues.unrelate(edge));
  const { source, target } = edge;
  for (const [number, other] of [
    [source, target],
    [target, source],
  ] as const) {
    const issue = await issues.find({ number });
    if (issue) {
      const detail = { side: sideAt(number, edge), number: other, added };
      await issues.record(actor.id, issue.id, { kind: "link", detail });
      if (number === source) {
        await issues.touch([issue.id]);
      }
    }
  }
}

/**
 * Needs the workspace alone. Two changes that each look fine can close a loop together, also when
 * they have no issue in common.
 */
async function addEdge(records: WorkspaceRecords, actor: Actor, edge: Edge, other: number) {
  const { source, kind, target } = edge;
  if (await records.issues.leads(kind, target, source)) {
    throw new Problem("issue_loop");
  }
  await checkOther(records, other);
  await saveEdge(records, actor, edge, true);
}

type LinkChange = Extract<ChangeIssueInput, { property: "parent" | "relation" }>;
type ValueChange = Exclude<ChangeIssueInput, LinkChange>;

const COLUMNS = {
  status: "status",
  priority: "priority",
  assignee: "assigneeId",
  due: "dueOn",
} as const;

/**
 * Adds a change to the activity. An assignment and closing are news, and whoever is assigned follows
 * the issue from then on. Needs the lock of the issue.
 */
async function recordChange(
  { issues, comments }: WorkspaceRecords,
  actor: Actor,
  issueId: string,
  { property, from, to }: ValueChange,
) {
  const event = { kind: property, detail: { from, to } };
  const assigneeId = property === "assignee" ? to : null;
  const isClosed = property === "status" && isOpen(from) && !isOpen(to);
  if (assigneeId === null && !isClosed) {
    await issues.record(actor.id, issueId, event);
    return;
  }
  const position = await comments.nextNews(issueId);
  await issues.record(actor.id, issueId, event, position);
  if (assigneeId !== null) {
    await comments.follow(issueId, [assigneeId], position - 1);
  }
}

const originalOf = ({ links }: IssueRow) => links.find(({ kind }) => kind === "duplicate")?.number;

/**
 * Compares and writes one property. Needs the lock of the issue and its row as it is under that lock,
 * so of two changes to one property the second sees the first. The value and its line in the activity
 * are saved together or not at all. An issue that is no duplicate any more loses its original.
 */
async function applyChange(
  records: WorkspaceRecords,
  actor: Actor,
  row: IssueRow,
  input: ValueChange,
) {
  const { property, from, to } = input;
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
  await recordChange(records, actor, row.id, input);
  if (property === "status" && isOpen(to) && !isOpen(from)) {
    await releaseFormer(records, actor, row);
  }
  const original = originalOf(row);
  if (property === "status" && original !== undefined) {
    await saveEdge(records, actor, edgeAt(row.number, "duplicate_of", original), false);
  }
}

/** As `applyChange`, for what links two issues. Needs the workspace alone and the lock of both. */
async function applyLink(
  records: WorkspaceRecords,
  actor: Actor,
  row: IssueRow,
  input: LinkChange,
) {
  const { number } = row;
  if (input.property === "parent") {
    const { from, to } = input;
    if (row.parent === to) {
      return;
    }
    if (row.parent !== from) {
      throw new Problem("changed_elsewhere");
    }
    if (from !== null) {
      await saveEdge(records, actor, parentOf(number, from), false);
    }
    if (to !== null) {
      await addEdge(records, actor, parentOf(number, to), to);
    }
    return;
  }
  const { side, other, from, to } = input;
  const edge = edgeAt(number, side, other);
  const isThere = await records.issues.isRelated(edge);
  if (isThere === to) {
    return;
  }
  const isDuplicate = to && side === "duplicate_of";
  if (isThere !== from || (isDuplicate && originalOf(row) !== undefined)) {
    throw new Problem("changed_elsewhere");
  }
  if (!to) {
    await saveEdge(records, actor, edge, false);
    return;
  }
  await addEdge(records, actor, edge, other);
  if (isDuplicate) {
    await applyChange(records, actor, row, {
      property: "status",
      from: row.status,
      to: "duplicate",
    });
  }
}

const isLink = (input: ChangeIssueInput): input is LinkChange =>
  input.property === "parent" || input.property === "relation";

/** Every issue that a change writes to. */
async function involved({ issues }: WorkspaceRecords, number: number, input: ChangeIssueInput) {
  switch (input.property) {
    case "parent":
      return [number, input.from, input.to].filter((each) => each !== null);
    case "relation":
      return [number, input.other];
    case "status": {
      const row = input.from === "duplicate" ? await issues.find({ number }) : undefined;
      const original = row && originalOf(row);
      return original === undefined ? [number] : [number, original];
    }
    default:
      return [number];
  }
}

export function changeIssue(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, number }: Target,
  input: ChangeIssueInput,
): Promise<Issue> {
  const isAlone =
    isLink(input) || (input.property === "status" && [input.from, input.to].includes("duplicate"));
  const lock = isAlone ? true : "shared";
  return enter(database, { userId: actor.id, workspaceId, lock }, async (entry) => {
    const { records } = entry;
    await records.issues.lock(...(await involved(records, number, input)));
    const row = await liveIssue(entry, number);
    await (isLink(input)
      ? applyLink(records, actor, row, input)
      : applyChange(records, actor, row, input));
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
