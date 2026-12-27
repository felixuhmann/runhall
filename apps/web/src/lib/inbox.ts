import type { Inbox, InboxItem, IssueNewsItem, RequestCard } from "@company/shared";
import { statusName } from "./issues.ts";
import { pauseText } from "./messages.ts";

export const inboxPath = (workspaceId: string) => `/w/${workspaceId}/inbox`;
export const requestPath = (workspaceId: string, requestId: string) =>
  `${inboxPath(workspaceId)}/requests/${requestId}`;
export const newsPath = (workspaceId: string, conversationId: string) =>
  `${inboxPath(workspaceId)}/news/${conversationId}`;

export const issueNewsPath = (workspaceId: string, number: number) =>
  `${inboxPath(workspaceId)}/issues/${number}`;

/** The news of threads and of issues in one list, the newest first. */
export const newsIn = ({ news, issues }: Inbox) =>
  [
    ...news.map((it) => ({ kind: "thread" as const, ...it })),
    ...issues.map((it) => ({ kind: "issue" as const, ...it })),
  ].toSorted((one, other) =>
    (other.items[0]?.at ?? "").localeCompare(one.items[0]?.at ?? "", "en"),
  );

/** In the order of the list: what waits, then the news. */
export const pathsOf = (workspaceId: string, inbox: Inbox) => [
  ...inbox.waiting.map(({ card }) => requestPath(workspaceId, card.id)),
  ...newsIn(inbox).map((it) =>
    it.kind === "thread"
      ? newsPath(workspaceId, it.thread.id)
      : issueNewsPath(workspaceId, it.issue.number),
  ),
];

/**
 * Where to go on from the entry at `path`: the one after it that is still there, or the first one
 * again. Without another entry it is the inbox itself. `known` are the paths from when the entry
 * was still in the list.
 */
export function nextPath(
  workspaceId: string,
  inbox: Inbox,
  path: string,
  known = pathsOf(workspaceId, inbox),
) {
  const current = pathsOf(workspaceId, inbox).filter((it) => it !== path);
  const after = known.slice(known.indexOf(path) + 1);
  return after.find((it) => current.includes(it)) ?? current[0] ?? inboxPath(workspaceId);
}

/** Up to when this person has seen each thread, by its ID. */
export type Seen = Record<string, string>;

/** The inbox without news that this person has seen, for a list from before the server knew. */
export const withoutSeen = ({ news, ...others }: Inbox, seen: Seen): Inbox => ({
  ...others,
  news: news.flatMap(({ thread, items }) => {
    const fresh = items.filter(({ at }) => at > (seen[thread.id] ?? ""));
    return fresh.length > 0 ? [{ thread, items: fresh }] : [];
  }),
});

/** Up to which news this person has seen an issue, by its ID: what they saw, and what the server knows. */
export type SeenIssues = Record<string, { shown: number; confirmed: number }>;

/** The same for the news of issues. */
export const withoutSeenIssues = ({ issues, ...others }: Inbox, seen: SeenIssues): Inbox => ({
  ...others,
  issues: issues.flatMap(({ issue, items }) => {
    const fresh = items.filter(({ position }) => position > (seen[issue.id]?.shown ?? 0));
    return fresh.length > 0 ? [{ issue, items: fresh }] : [];
  }),
});

/** What a card wants, in words that never hold anything from a page. */
export function wants({ agent, kind }: Pick<RequestCard, "agent" | "kind">) {
  switch (kind) {
    case "takeover":
      return `${agent.name} asks you to take over`;
    case "question":
      return `${agent.name} asks you something`;
    case "approval":
      return `${agent.name} needs your permission`;
  }
}

/** The note after a decision, and how much is left. */
export function describeDecision({ state }: Pick<RequestCard, "state">, left: number) {
  const done =
    state === "answered" ? "Answered." : state === "allowed" ? "Allowed." : "Not allowed.";
  return `${done} ${left > 0 ? `${left} left.` : "Nothing else is waiting."}`;
}

export const describeItem = (item: InboxItem) =>
  item.kind === "flagged" ? item.line : pauseText(item.reason);

export function describeIssueItem(item: IssueNewsItem) {
  const who = item.by.name;
  switch (item.kind) {
    case "comment":
      return `${who} ${item.isMention ? "mentioned you" : "commented"}`;
    case "assigned":
      return `${who} assigned it to you`;
    case "closed":
      return `${who} moved it to ${statusName[item.to]}`;
  }
}
