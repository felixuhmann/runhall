import { z } from "zod";
import {
  author,
  inboxNews,
  inboxRequest,
  instant,
  lastEdit,
  pageTextInput,
  savePageInput,
  uuid as id,
  words,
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
export const issuePriority = z.enum(["none", "urgent", "high", "medium", "low"]);
export type IssuePriority = z.infer<typeof issuePriority>;

const OPEN: ReadonlySet<IssueStatus> = new Set(["backlog", "todo", "in_progress", "in_review"]);
export const isOpen = (status: IssueStatus) => OPEN.has(status);

/** A day and never a moment, such as 2027-01-05. PostgreSQL has no year 0. */
export const day = z.iso.date().refine((value) => !value.startsWith("0000"), "Choose a day.");

/** What people call an issue. Its prefix can change and its number cannot. */
export const issueKey = (prefix: string, number: number) => `${prefix}-${number}`;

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
/** What a person adds and removes. A parent is a property, and a duplicate names its original. */
export const relationSide = issueSide.extract(["blocks", "blocked_by", "related", "duplicate_of"]);
export type RelationSide = z.infer<typeof relationSide>;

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
  /** Also one in Trash, which is in no list. */
  parent: issueNumber.nullable(),
  /** Where it points to, also in Trash. Of two related issues the smaller number has the link. */
  links: z.array(
    z.object({ kind: z.enum(["blocks", "related", "duplicate"]), number: issueNumber }),
  ),
});
export type IssueSummary = z.infer<typeof issueSummary>;

const line = z.object({ by: author, at: instant });
const comment = line.extend({
  id,
  authorId: id,
  /** Markdown that names people as `<person:ID>`. Null once deleted. */
  body: z.string().nullable(),
  /** The people it names, also those who left. */
  mentions: z.array(issuePerson),
  editedAt: instant.nullable(),
});
export type IssueComment = z.infer<typeof comment>;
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
  /** The other issue became this to it, or stopped being it. */
  line.extend({
    kind: z.literal("link"),
    side: issueSide,
    number: issueNumber,
    added: z.boolean(),
  }),
  line.extend({ kind: z.literal("trashed") }),
  line.extend({ kind: z.literal("restored") }),
  /** A deleted one is only here while it has replies. They are the oldest first. */
  comment.extend({ kind: z.literal("comment"), replies: z.array(comment) }),
]);
export type IssueActivity = z.infer<typeof issueActivity>;

const relatedIssue = z.object({
  side: issueSide,
  issue: issueSummary.pick({ id: true, number: true, title: true, status: true, assignee: true }),
});
export type RelatedIssue = z.infer<typeof relatedIssue>;

export const issue = issueSummary.extend({
  body: z.string(),
  revision: z.int(),
  /** Of the title and the text. */
  lastEdit,
  activity: z.array(issueActivity),
  /** Its relations in both directions, without issues in Trash. */
  related: z.array(relatedIssue),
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
  z.object({
    property: z.literal("parent"),
    from: issueNumber.nullable(),
    to: issueNumber.nullable(),
  }),
  /** Whether there is this one relation to the other issue. */
  z.object({
    property: z.literal("relation"),
    side: relationSide,
    other: issueNumber,
    from: z.boolean(),
    to: z.boolean(),
  }),
]);
export type ChangeIssueInput = z.infer<typeof changeIssueInput>;

/** Where a list ends, for asking what changed after it. Digits that always fit the database. */
const cursor = z.string().regex(/^\d{1,18}$/u);
export const issuesInput = z.object({ since: cursor.nullable() });
export const issueList = z.object({
  cursor,
  /** Whether these are all there are, or only what changed. */
  all: z.boolean(),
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

const newsOfIssue = line.extend({ position: z.int() });
const issueNewsItem = z.discriminatedUnion("kind", [
  newsOfIssue.extend({
    kind: z.literal("comment"),
    /** How it begins, with names instead of IDs. */
    text: z.string(),
    /** Whether it names the caller. */
    isMention: z.boolean(),
  }),
  /** The caller was assigned. */
  newsOfIssue.extend({ kind: z.literal("assigned") }),
  newsOfIssue.extend({ kind: z.literal("closed"), to: issueStatus }),
]);
export type IssueNewsItem = z.infer<typeof issueNewsItem>;
/** What others did about one issue since the caller last saw it, newest first. */
export const issueNews = z.object({
  issue: z.object({ id, number: z.int(), title: z.string() }),
  items: z.array(issueNewsItem).min(1),
});
export type IssueNews = z.infer<typeof issueNews>;

export const inbox = z.object({
  /** Oldest first. */
  waiting: z.array(inboxRequest),
  /** The newest `NEWS_LIMIT` threads. */
  news: z.array(inboxNews),
  /** The newest `NEWS_LIMIT` issues. */
  issues: z.array(issueNews),
});
export type Inbox = z.infer<typeof inbox>;
