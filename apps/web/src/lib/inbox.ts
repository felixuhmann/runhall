import type { Inbox, InboxItem, RequestCard } from "@company/shared";
import { pauseText } from "./messages.ts";

export const inboxPath = (workspaceId: string) => `/w/${workspaceId}/inbox`;
export const requestPath = (workspaceId: string, requestId: string) =>
  `${inboxPath(workspaceId)}/requests/${requestId}`;
export const newsPath = (workspaceId: string, conversationId: string) =>
  `${inboxPath(workspaceId)}/news/${conversationId}`;

/** In the order of the list: what waits, then the news. */
export const pathsOf = (workspaceId: string, { waiting, news }: Inbox) => [
  ...waiting.map(({ card }) => requestPath(workspaceId, card.id)),
  ...news.map(({ thread }) => newsPath(workspaceId, thread.id)),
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
export const withoutSeen = ({ waiting, news }: Inbox, seen: Seen): Inbox => ({
  waiting,
  news: news.flatMap(({ thread, items }) => {
    const fresh = items.filter(({ at }) => at > (seen[thread.id] ?? ""));
    return fresh.length > 0 ? [{ thread, items: fresh }] : [];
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
  item.kind === "flagged" ? item.line : pauseText[item.reason];
