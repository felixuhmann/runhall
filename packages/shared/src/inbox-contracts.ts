import { z } from "zod";
import { author, inboxNews, inboxRequest, instant, uuid as id } from "./contracts.ts";
import { issueStatus } from "./issue-contracts.ts";

/** `position` is its number among the news of the issue. */
const newsOfIssue = z.object({ by: author, at: instant, position: z.int() });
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
