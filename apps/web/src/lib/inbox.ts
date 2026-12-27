import type { Inbox, InboxItem, RequestCard } from "@company/shared";
import { pauseText } from "./messages.ts";

export const inboxPath = (workspaceId: string) => `/w/${workspaceId}/inbox`;
export const requestPath = (workspaceId: string, requestId: string) =>
  `${inboxPath(workspaceId)}/requests/${requestId}`;
export const newsPath = (workspaceId: string, conversationId: string) =>
  `${inboxPath(workspaceId)}/news/${conversationId}`;

/** In the order of the list: what waits, then the news. */
const entriesOf = (workspaceId: string, { waiting, news }: Inbox) => [
  ...waiting.map(({ card, thread }) => ({
    path: requestPath(workspaceId, card.id),
    threadId: thread.id,
  })),
  ...news.map(({ thread }) => ({ path: newsPath(workspaceId, thread.id), threadId: thread.id })),
];

/**
 * Where to go on from the entry at `path`: the one after it, or the first one again. Without another
 * entry it is the inbox itself. `without` leaves out a thread whose entries are about to go.
 */
export function nextPath(workspaceId: string, inbox: Inbox, path: string, without?: string) {
  const entries = entriesOf(workspaceId, inbox);
  const at = entries.findIndex((entry) => entry.path === path);
  const next = [...entries.slice(at + 1), ...entries.slice(0, at + 1)].find(
    (entry) => entry.path !== path && entry.threadId !== without,
  );
  return next?.path ?? inboxPath(workspaceId);
}

/** What a card wants, in words that never hold anything from a page. */
export const wants = ({ agent, kind }: Pick<RequestCard, "agent" | "kind">) =>
  kind === "question" ? `${agent.name} asks you something` : `${agent.name} needs your permission`;

/** The note after a decision, and how much is left. */
export function describeDecision({ state }: Pick<RequestCard, "state">, left: number) {
  const done =
    state === "answered" ? "Answered." : state === "allowed" ? "Allowed." : "Not allowed.";
  return `${done} ${left > 0 ? `${left} left.` : "Nothing else is waiting."}`;
}

export const describeItem = (item: InboxItem) =>
  item.kind === "flagged" ? item.line : pauseText[item.reason];
