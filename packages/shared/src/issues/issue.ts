import { z } from "zod";
import { dealState } from "../deals/state.ts";
import {
  namedAgent,
  activityLine,
  customerName,
  lastEdit,
  projectName,
  workPerson,
  label,
} from "../names.ts";
import { pageTextInput, savePageInput } from "../pages/page.ts";
import { id, day } from "../primitives.ts";
import { projectChoice } from "../projects/project.ts";
import { workThread } from "../threads/thread.ts";
import { comment } from "./comment.ts";
import {
  issueStatus,
  issuePriority,
  issueSide,
  issueNumber,
  issueSummary,
  assignment,
  relationSide,
  issuePosition,
} from "./status.ts";

/** What an issue says about a deal: whose it is, and whether it is still open. */
export const dealChoice = customerName.extend({ companyId: id, state: dealState });
export type DealChoice = z.infer<typeof dealChoice>;

export const placement = z
  .object({ project: projectName, milestone: projectName.nullable() })
  .nullable();
export type Placement = z.infer<typeof placement>;

const named = z.object({ id, name: z.string() });
const issueActivity = z.discriminatedUnion("kind", [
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
    to: issuePosition,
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

export const followInput = z.object({ following: z.boolean() });
export type FollowInput = z.infer<typeof followInput>;
/** `through` is the newest news that the caller saw. Anything after it stays news. */
export const readIssueInput = z.object({ through: z.int().min(0).max(2_147_483_647) });
export type ReadIssueInput = z.infer<typeof readIssueInput>;
