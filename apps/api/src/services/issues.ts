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
import { workEvent } from "../domain/issue.ts";
import { daysLeft, nextRevision } from "../domain/page.ts";
import type { WorkspaceRecords } from "../repositories/workspace-records.ts";
import { enter } from "./gate.ts";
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

/** Needs either workspace lock, so that nobody chosen here can go in between. */
async function checkAssignee({ records }: Entry, userId: string | null) {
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
    await checkAssignee(entry, input.assigneeId);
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

function valuesOf({ property, to }: ChangeIssueInput) {
  switch (property) {
    case "status":
      return { status: to };
    case "priority":
      return { priority: to };
    case "assignee":
      return { assigneeId: to };
    case "due":
      return { dueOn: to };
  }
}

/**
 * Compares and writes under the lock of the issue, so of two changes to one property the second sees
 * the first. The value and its line in the activity are saved together or not at all.
 */
export function changeIssue(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, number }: Target,
  input: ChangeIssueInput,
): Promise<Issue> {
  return enter(database, { userId: actor.id, workspaceId, lock: "shared" }, async (entry) => {
    const { records } = entry;
    await records.issues.lock(number);
    const row = await liveIssue(entry, number);
    const { property, from, to } = input;
    const now = {
      status: row.status,
      priority: row.priority,
      assignee: row.assignee?.userId ?? null,
      due: row.dueOn,
    }[property];
    if (now === to) {
      return describe(entry, row);
    }
    if (now !== from) {
      throw new Problem("changed_elsewhere");
    }
    if (property === "assignee") {
      await checkAssignee(entry, to);
    }
    await records.issues.change(row.id, valuesOf(input));
    await records.issues.record(
      actor.id,
      row.id,
      workEvent.parse({ kind: property, detail: { from, to } }),
    );
    if (property === "status" && isOpen(to) && !isOpen(from)) {
      await releaseFormer(entry, actor, row);
    }
    return describeNow(entry, number);
  });
}

/** Someone who left keeps closed issues. One that opens again needs somebody who is there. */
async function releaseFormer({ records }: Entry, actor: Actor, { id, assignee }: IssueRow) {
  if (assignee && !(await records.member(assignee.userId))) {
    const { userId } = assignee;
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
