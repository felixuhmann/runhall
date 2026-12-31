import { z } from "zod";
import { workPerson } from "../names.ts";
import { id, day } from "../primitives.ts";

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
export const NOBODY = "No assignee";
export const NO_LABEL = "No label";
export const NO_AGENT = "No agent";
export const NO_PARENT = "No parent";
export const NO_PROJECT = "No project";
export const NO_DEAL = "No deal";
export const NO_MILESTONE = "No milestone";

const OPEN: ReadonlySet<IssueStatus> = new Set(["backlog", "todo", "in_progress", "in_review"]);
export const isOpen = (status: IssueStatus) => OPEN.has(status);
/** How much of some work is done. What is canceled or a duplicate does not count. */
export function progressOf(issues: Array<{ status: IssueStatus }>) {
  const counted = issues.filter(({ status }) => status !== "canceled" && status !== "duplicate");
  return { done: counted.filter(({ status }) => status === "done").length, of: counted.length };
}

/** What people call an issue. Its prefix can change and its number cannot. */
export const issueKey = (prefix: string, number: number) => `${prefix}-${number}`;
/** The number in FOR-12, for-12 or #12. A key with another prefix names no issue here. */
export function readIssueKey(text: string, prefix: string): number | null {
  const [, before, digits] = /^(.*\D)(\d{1,9})$/u.exec(text.trim()) ?? [];
  return before === "#" || before?.toUpperCase() === `${prefix}-` ? Number(digits) : null;
}

/** Numbers never change and are never given twice, so issues name each other by them. */
export const issueNumber = z.int().min(1).max(999_999_999);
/** What another issue is to this one: this one “blocks” it, or is a “duplicate of” it. */
export const issueSide = z.enum([
  "parent",
  "child",
  "blocks",
  "blocked_by",
  "related",
  "duplicate_of",
  "duplicated_by",
]);
export type IssueSide = z.infer<typeof issueSide>;
export const sideName: Record<IssueSide, string> = {
  parent: "Parent",
  child: "Sub-issues",
  blocks: "Blocks",
  blocked_by: "Blocked by",
  related: "Related",
  duplicate_of: "Duplicate of",
  duplicated_by: "Duplicates",
};
/** What a person adds and removes. A parent is a property, and a duplicate names its original. */
export const relationSide = issueSide.extract(["blocks", "blocked_by", "related", "duplicate_of"]);
export type RelationSide = z.infer<typeof relationSide>;

/** The milestone is one of that project. Two people who change either meet, so both go together. */
export const assignment = z.object({ projectId: id, milestoneId: id.nullable() }).nullable();
export type Assignment = z.infer<typeof assignment>;
export const isSameAssignment = (one: Assignment, other: Assignment) =>
  one?.projectId === other?.projectId && one?.milestoneId === other?.milestoneId;

/** Where an issue stands in the order by hand. Text that is compared as text, never a number. */
export const issuePosition = z.string().regex(/^\d+$/u);

export const issueSummary = z.object({
  id,
  number: z.int(),
  title: z.string(),
  status: issueStatus,
  priority: issuePriority,
  /** Also someone who left, when the issue was closed before. */
  assignee: workPerson.nullable(),
  /** The agent that works on it, beside the assignee. */
  agentId: id.nullable(),
  dueOn: day.nullable(),
  /** Also one in Trash, which is in no list. */
  parent: issueNumber.nullable(),
  /**
   * Where its other relations point to, also in Trash. Of two related issues the smaller number has
   * it. Who points here is only in `relations` of an issue, or follows from the whole list.
   */
  pointsTo: z.array(
    z.object({ kind: z.enum(["blocks", "related", "duplicate"]), number: issueNumber }),
  ),
  labelIds: z.array(id),
  /** Null also while its project is in Trash. */
  assignment,
  /** An issue with a deal is a follow-up. Null also while its deal is in Trash. */
  dealId: id.nullable(),
  /** The customer that somebody set on it. `customerOf` says which one counts. */
  companyId: id.nullable(),
  /** Null until someone placed it by hand. */
  position: issuePosition.nullable(),
});
export type IssueSummary = z.infer<typeof issueSummary>;
