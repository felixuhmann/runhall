import { z } from "zod";
import { issueStatus } from "../issues/status.ts";
import { author, salesRef, namedAgent } from "../names.ts";
import { instant, id } from "../primitives.ts";
import { routineNews } from "../routines/routine.ts";
import { activityTarget } from "../sales-activity/activity.ts";
import { requestCard } from "../threads/request.ts";
import { pauseReason } from "../threads/run.ts";

/** `position` is its number among the news of the issue, company or deal. */
const numbered = z.object({ by: author, at: instant, position: z.int() });
const said = numbered.extend({
  kind: z.literal("comment"),
  /** How it begins, with names instead of IDs. */
  text: z.string(),
  /** Whether it names the caller. */
  isMention: z.boolean(),
});
const issueNewsItem = z.discriminatedUnion("kind", [
  said,
  /** The caller was assigned. */
  numbered.extend({ kind: z.literal("assigned") }),
  numbered.extend({ kind: z.literal("closed"), to: issueStatus }),
]);
export type IssueNewsItem = z.infer<typeof issueNewsItem>;
/** What others did about one issue since the caller last saw it, newest first. */
export const issueNews = z.object({
  issue: z.object({ id, number: z.int(), title: z.string() }),
  items: z.array(issueNewsItem).min(1),
});
export type IssueNews = z.infer<typeof issueNews>;

const salesNewsItem = z.discriminatedUnion("kind", [
  /** Also a call, meeting or email that names the caller. */
  said,
  /** The caller was made the owner. */
  numbered.extend({ kind: z.literal("owner") }),
  /** `leads` is whether the caller leads the project that came of it. */
  numbered.extend({ kind: z.literal("won"), leads: z.boolean() }),
  numbered.extend({ kind: z.literal("lost") }),
]);
export type SalesNewsItem = z.infer<typeof salesNewsItem>;
/** The same about one company or deal. */
export const salesNews = z.object({
  about: salesRef.extend({ kind: activityTarget.shape.kind }),
  items: z.array(salesNewsItem).min(1),
});
export type SalesNews = z.infer<typeof salesNews>;

/** A thread that has something in the inbox. */
const inboxThread = z.object({ id, agentId: id, name: z.string() });
/**
 * A card that waits for the caller. `thread` is where the work began. Without `isOrigin`, the caller
 * cannot open that one, and it is the thread of the agent.
 */
export const inboxRequest = z.object({
  card: requestCard,
  thread: inboxThread,
  isOrigin: z.boolean(),
  /** The start of a routine that asks, also from a task. Null for the work of a person. */
  routineRun: z.object({ id, routineId: id }).nullable(),
});
/** What an agent put there, or work that only a person can continue. */
const inboxItem = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("flagged"), agent: namedAgent, line: z.string(), at: instant }),
  z.object({ kind: z.literal("paused"), agent: namedAgent, reason: pauseReason, at: instant }),
]);
/** What happened in one thread since the caller last saw it, newest first. */
export const inboxNews = z.object({ thread: inboxThread, items: z.array(inboxItem).min(1) });

export const inbox = z.object({
  /** Oldest first. */
  waiting: z.array(inboxRequest),
  /** The newest `NEWS_LIMIT` threads. */
  news: z.array(inboxNews),
  /** The newest `NEWS_LIMIT` issues. */
  issues: z.array(issueNews),
  /** The newest `NEWS_LIMIT` companies and deals. */
  sales: z.array(salesNews),
  /** One for each routine that has trouble and belongs to the caller. */
  routines: z.array(routineNews),
});
export type Inbox = z.infer<typeof inbox>;

export type InboxRequest = z.infer<typeof inboxRequest>;
export type InboxNews = z.infer<typeof inboxNews>;
export type InboxItem = InboxNews["items"][number];
