import { z } from "zod";
import {
  author,
  instant,
  lastEdit,
  pageTextInput,
  savePageInput,
  uuid as id,
} from "./contracts.ts";

export const issueStatus = z.enum([
  "backlog",
  "todo",
  "in_progress",
  "in_review",
  "done",
  "canceled",
  "duplicate",
]);
export type IssueStatus = z.infer<typeof issueStatus>;
export const statusName: Record<IssueStatus, string> = {
  backlog: "Backlog",
  todo: "To do",
  in_progress: "In progress",
  in_review: "In review",
  done: "Done",
  canceled: "Canceled",
  duplicate: "Duplicate",
};
export const issuePriority = z.enum(["none", "urgent", "high", "medium", "low"]);
export type IssuePriority = z.infer<typeof issuePriority>;
export const priorityName: Record<IssuePriority, string> = {
  none: "No priority",
  urgent: "Urgent",
  high: "High",
  medium: "Medium",
  low: "Low",
};

const OPEN: ReadonlySet<IssueStatus> = new Set(["backlog", "todo", "in_progress", "in_review"]);
export const isOpen = (status: IssueStatus) => OPEN.has(status);

/** A day and never a moment, such as 2027-01-05. PostgreSQL has no year 0. */
export const day = z.iso.date().refine((value) => !value.startsWith("0000"), "Choose a day.");

/** What people call an issue. Its prefix can change and its number cannot. */
export const issueKey = (prefix: string, number: number) => `${prefix}-${number}`;
/** The number in FOR-12, for-12 or #12. A key with another prefix names no issue here. */
export function readIssueKey(text: string, prefix: string): number | null {
  const [, before, digits] = /^(.*\D)(\d{1,9})$/u.exec(text.trim()) ?? [];
  return before === "#" || before?.toUpperCase() === `${prefix}-` ? Number(digits) : null;
}

const issuePerson = z.object({ userId: id, name: z.string() });
export const issueSummary = z.object({
  id,
  number: z.int(),
  title: z.string(),
  status: issueStatus,
  priority: issuePriority,
  /** Also someone who left, when the issue was closed before. */
  assignee: issuePerson.nullable(),
  dueOn: day.nullable(),
});
export type IssueSummary = z.infer<typeof issueSummary>;

/** `thread` is where an agent did it. Null for a person, and unless the caller can open it. */
const line = z.object({
  by: author,
  at: instant,
  thread: z.object({ agentId: id, conversationId: id }).nullable(),
});
export const issueActivity = z.discriminatedUnion("kind", [
  line.extend({ kind: z.literal("created") }),
  line.extend({ kind: z.literal("title"), from: z.string(), to: z.string() }),
  line.extend({ kind: z.literal("text") }),
  line.extend({ kind: z.literal("status"), from: issueStatus, to: issueStatus }),
  line.extend({ kind: z.literal("priority"), from: issuePriority, to: issuePriority }),
  line.extend({
    kind: z.literal("assignee"),
    from: issuePerson.nullable(),
    to: issuePerson.nullable(),
  }),
  line.extend({ kind: z.literal("due"), from: day.nullable(), to: day.nullable() }),
  /** `who` was assigned and left the workspace. */
  line.extend({ kind: z.literal("assignee_left"), who: issuePerson }),
  line.extend({ kind: z.literal("trashed") }),
  line.extend({ kind: z.literal("restored") }),
]);
export type IssueActivity = z.infer<typeof issueActivity>;

export const issue = issueSummary.extend({
  body: z.string(),
  revision: z.int(),
  /** Of the title and the text. */
  lastEdit,
  activity: z.array(issueActivity),
});
export type Issue = z.infer<typeof issue>;

/** The client picks the ID, so that repeating the request makes no second issue. */
export const createIssueInput = pageTextInput.extend({
  id,
  status: issueStatus,
  priority: issuePriority,
  assigneeId: id.nullable(),
  dueOn: day.nullable(),
});
export type CreateIssueInput = z.infer<typeof createIssueInput>;
/** `baseRevision` is the revision the writer started from. */
export const saveIssueTextInput = savePageInput;
/** `from` is the value the person saw. */
export const changeIssueInput = z.discriminatedUnion("property", [
  z.object({ property: z.literal("status"), from: issueStatus, to: issueStatus }),
  z.object({ property: z.literal("priority"), from: issuePriority, to: issuePriority }),
  z.object({ property: z.literal("assignee"), from: id.nullable(), to: id.nullable() }),
  z.object({ property: z.literal("due"), from: day.nullable(), to: day.nullable() }),
]);
export type ChangeIssueInput = z.infer<typeof changeIssueInput>;

/** Where a list ends, for asking what changed after it. Digits that always fit the database. */
const cursor = z.string().regex(/^\d{1,18}$/u);
export const issuesInput = z.object({ since: cursor.nullable() });
export const issueList = z.object({
  cursor,
  /** Whether these are all there are, or only what changed. */
  all: z.boolean(),
  issuePrefix: z.string(),
  issues: z.array(issueSummary),
  gone: z.array(id),
});
export type IssueList = z.infer<typeof issueList>;
export const trashedIssue = z.object({
  id,
  number: z.int(),
  title: z.string(),
  daysLeft: z.int(),
});
export type TrashedIssue = z.infer<typeof trashedIssue>;
