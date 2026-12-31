import { z } from "zod";
import { dealState } from "../deals/closing.ts";
import {
  activityLine,
  customerName,
  day,
  instant,
  lastEdit,
  mention,
  pageTextInput,
  projectName,
  savePageInput,
  uuid as id,
  words,
  workPerson,
  workThread,
} from "../threads/conversation.ts";
import { projectChoice } from "../projects/project.ts";
import type { Clash } from "../threads/conversation.ts";
import type { ProjectChoice } from "../projects/project.ts";
import { namedAgent } from "../skills/skill.ts";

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
const issueNumber = z.int().min(1).max(999_999_999);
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

export const label = z.object({ id, name: z.string() });
export type Label = z.infer<typeof label>;
const labelName = z.string().trim().min(1, "Enter a name.").max(40, "Use 40 characters or fewer.");
/** The client picks the ID, so that repeating the request makes no second label. */
export const createLabelInput = z.object({ id, name: labelName });
export type CreateLabelInput = z.infer<typeof createLabelInput>;
export const renameLabelInput = z.object({ name: labelName });

/** The milestone is one of that project. Two people who change either meet, so both go together. */
const assignment = z.object({ projectId: id, milestoneId: id.nullable() }).nullable();
export type Assignment = z.infer<typeof assignment>;
export const isSameAssignment = (one: Assignment, other: Assignment) =>
  one?.projectId === other?.projectId && one?.milestoneId === other?.milestoneId;

/** Where an issue stands in the order by hand. Text that is compared as text, never a number. */
const position = z.string().regex(/^\d+$/u);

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
  position: position.nullable(),
});
export type IssueSummary = z.infer<typeof issueSummary>;

export const byId = <Row extends { id: string }>(rows: Array<Row>): ReadonlyMap<string, Row> =>
  new Map(rows.map((row) => [row.id, row]));

/** What an issue says about a deal: whose it is, and whether it is still open. */
export const dealChoice = customerName.extend({ companyId: id, state: dealState });
export type DealChoice = z.infer<typeof dealChoice>;

type Placed = Pick<IssueSummary, "assignment" | "dealId">;
/** The projects and deals that are not in Trash, by their ID. They say who the customer of an issue is. */
export interface Places {
  projects: ReadonlyMap<string, Pick<ProjectChoice, "name" | "companyId">>;
  deals: ReadonlyMap<string, DealChoice>;
}
/** The customer that an issue has whatever is set on it, and what gives it. Null when its own one counts. */
export function givenCustomerOf(
  { assignment: place, dealId }: Placed,
  { projects, deals }: Places,
) {
  const project = place && projects.get(place.projectId);
  if (project?.companyId) {
    return { by: "project" as const, name: project.name, companyId: project.companyId };
  }
  const deal = dealId === null ? undefined : deals.get(dealId);
  return deal ? { by: "deal" as const, name: deal.name, companyId: deal.companyId } : null;
}
/**
 * The customer of an issue is that of its project. Without one there it is that of its deal, and
 * without a deal the one that somebody set on the issue. What is in Trash gives none until it is
 * restored.
 */
export const customerOf = (issue: Placed & Pick<IssueSummary, "companyId">, places: Places) =>
  givenCustomerOf(issue, places)?.companyId ?? issue.companyId;
/** The project and the deal of an issue when they belong to two customers. Nobody can put it there. */
export function clashOf({ assignment: place, dealId }: Placed, { projects, deals }: Places) {
  const project = place && projects.get(place.projectId);
  const deal = dealId === null ? undefined : deals.get(dealId);
  return project?.companyId && deal && project.companyId !== deal.companyId
    ? { project: { name: project.name, companyId: project.companyId }, deal }
    : null;
}
const describeOwners = ({ project, deal }: Clash) =>
  `The project ${project.name} belongs to ${project.customer} and the deal ${deal.name} to ${deal.customer}`;
export const describeClash = (clash: Clash) =>
  `${describeOwners(clash)}, so an issue cannot be in both.`;
/** Why a deal cannot have the project. */
export const describeDealClash = (clash: Clash) =>
  `${describeOwners(clash)}, so they do not go together.`;

export const placement = z
  .object({ project: projectName, milestone: projectName.nullable() })
  .nullable();
export type Placement = z.infer<typeof placement>;

export const comment = activityLine.extend({
  id,
  authorId: id,
  /** Markdown that names people as `<person:ID>` and agents as `<agent:ID>`. Null once deleted. */
  body: z.string().nullable(),
  /** Whom it names, also those who left or were deleted. */
  mentions: z.array(mention.extend({ name: z.string() })),
  editedAt: instant.nullable(),
});
export type IssueComment = z.infer<typeof comment>;
const named = z.object({ id, name: z.string() });
export const issueActivity = z.discriminatedUnion("kind", [
  activityLine.extend({ kind: z.literal("created") }),
  activityLine.extend({ kind: z.literal("title"), from: z.string(), to: z.string() }),
  activityLine.extend({ kind: z.literal("text") }),
  activityLine.extend({ kind: z.literal("status"), from: issueStatus, to: issueStatus }),
  activityLine.extend({ kind: z.literal("priority"), from: issuePriority, to: issuePriority }),
  activityLine.extend({
    kind: z.literal("assignee"),
    from: workPerson.nullable(),
    to: workPerson.nullable(),
  }),
  activityLine.extend({ kind: z.literal("agent"), from: named.nullable(), to: named.nullable() }),
  activityLine.extend({ kind: z.literal("due"), from: day.nullable(), to: day.nullable() }),
  /** With the name it had then. */
  activityLine.extend({ kind: z.literal("label"), label, added: z.boolean() }),
  /** With the names they had then. */
  activityLine.extend({ kind: z.literal("project"), from: placement, to: placement }),
  /** With the names they had then. A project that gets another customer leaves no line here. */
  activityLine.extend({
    kind: z.literal("customer"),
    from: customerName.nullable(),
    to: customerName.nullable(),
  }),
  /** With the names they had then. */
  activityLine.extend({
    kind: z.literal("deal"),
    from: customerName.nullable(),
    to: customerName.nullable(),
  }),
  /** `who` was assigned and left the workspace. */
  activityLine.extend({ kind: z.literal("assignee_left"), who: workPerson }),
  /** The other issue became this to it, or stopped being it. */
  activityLine.extend({
    kind: z.literal("relation"),
    side: issueSide,
    number: issueNumber,
    added: z.boolean(),
  }),
  activityLine.extend({ kind: z.literal("trashed") }),
  activityLine.extend({ kind: z.literal("restored") }),
  /** A deleted one is only here while it has replies. They are the oldest first. */
  comment.extend({ kind: z.literal("comment"), replies: z.array(comment) }),
]);
export type IssueActivity = z.infer<typeof issueActivity>;

const issueRelation = z.object({
  side: issueSide,
  issue: issueSummary.pick({ id: true, number: true, title: true, status: true, assignee: true }),
});
export type IssueRelation = z.infer<typeof issueRelation>;

export const issue = issueSummary.extend({
  agent: namedAgent.nullable(),
  /** Those that the caller can open. The latest activity first. */
  threads: z.array(workThread),
  body: z.string(),
  revision: z.int(),
  /** Of the title and the text. */
  lastEdit,
  /** All of the workspace, and all projects that are not in Trash, so that an issue can be read alone. */
  labels: z.array(label),
  projects: z.array(projectChoice),
  deal: dealChoice.nullable(),
  /** That of `customerOf`. */
  customer: customerName.nullable(),
  activity: z.array(issueActivity),
  /** In both directions, without issues in Trash. */
  relations: z.array(issueRelation),
  /** The number of its newest news, at the same moment as the activity. */
  news: z.int(),
  /** Whether the caller follows it. */
  following: z.boolean(),
  /** Up to which news they have seen it. Null for someone who never had to do with it. */
  seen: z.int().nullable(),
});
export type Issue = z.infer<typeof issue>;

/** The client picks the ID, so that repeating the request makes no second issue. */
export const createIssueInput = pageTextInput.extend({
  id,
  status: issueStatus,
  priority: issuePriority,
  assigneeId: id.nullable(),
  dueOn: day.nullable(),
  parent: issueNumber.nullable(),
  labelIds: z.array(id),
  /** With a deal of another customer it answers `two_customers`. */
  assignment,
  dealId: id.nullable(),
  /** Another one than that of its project or deal answers `customer_given`. */
  companyId: id.nullable(),
});
export type CreateIssueInput = z.infer<typeof createIssueInput>;
/** `baseRevision` is the revision the writer started from. */
export const saveIssueTextInput = savePageInput;
/** What issues can be grouped by, so that moving one to another group changes it. */
const groupChanges = [
  z.object({ property: z.literal("status"), from: issueStatus, to: issueStatus }),
  z.object({ property: z.literal("priority"), from: issuePriority, to: issuePriority }),
  z.object({ property: z.literal("assignee"), from: id.nullable(), to: id.nullable() }),
  /** Adds a label, removes one or puts one in the place of another. Leaves all others alone. */
  z.object({ property: z.literal("label"), from: id.nullable(), to: id.nullable() }),
  /** Answers `two_customers` when its deal belongs to another customer than the project. */
  z.object({ property: z.literal("project"), from: assignment, to: assignment }),
  /** Answers `customer_given` when its project or deal has another customer. */
  z.object({ property: z.literal("customer"), from: id.nullable(), to: id.nullable() }),
  z.object({ property: z.literal("due"), from: day.nullable(), to: day.nullable() }),
] as const;
const groupChange = z.discriminatedUnion("property", groupChanges);
export type GroupChange = z.infer<typeof groupChange>;
/** `from` is the value the person saw. A place has none, because the last one to choose it wins. */
export const changeIssueInput = z.discriminatedUnion("property", [
  ...groupChanges,
  /** Another agent starts to work at once. No group changes it, because that costs money. */
  z.object({ property: z.literal("agent"), from: id.nullable(), to: id.nullable() }),
  /** Answers `two_customers` like a project. */
  z.object({ property: z.literal("deal"), from: id.nullable(), to: id.nullable() }),
  z.object({
    property: z.literal("parent"),
    from: issueNumber.nullable(),
    to: issueNumber.nullable(),
  }),
  z.object({
    property: z.literal("relation"),
    side: relationSide,
    other: issueNumber,
    added: z.boolean(),
    /** What the person saw. A new “duplicate of” closes the issue, and only from this status. */
    status: issueStatus,
  }),
  /** With `change` both are saved or neither. */
  z.object({
    property: z.literal("position"),
    to: position,
    change: groupChange.nullable(),
  }),
]);
export type ChangeIssueInput = z.infer<typeof changeIssueInput>;
/** What a change is about, beside its place. */
export const partOf = (input: ChangeIssueInput) =>
  input.property === "position" ? input.change : input;

export const trashedIssue = z.object({
  id,
  number: z.int(),
  title: z.string(),
  daysLeft: z.int(),
});
export type TrashedIssue = z.infer<typeof trashedIssue>;

const commentText = words("Write a comment.");
/** The client picks the ID, so that repeating the request makes no second comment. */
export const createCommentInput = z.object({ id, parentId: id.nullable(), body: commentText });
export type CreateCommentInput = z.infer<typeof createCommentInput>;
export const editCommentInput = z.object({ body: commentText });
export type EditCommentInput = z.infer<typeof editCommentInput>;
export const followInput = z.object({ following: z.boolean() });
export type FollowInput = z.infer<typeof followInput>;
/** `through` is the newest news that the caller saw. Anything after it stays news. */
export const readIssueInput = z.object({ through: z.int().min(0).max(2_147_483_647) });
export type ReadIssueInput = z.infer<typeof readIssueInput>;
