import { inboxNews, NEWS_LIMIT } from "@company/shared";
import type { Inbox, InboxNews, InboxRequest } from "@company/shared";
import type { NewsRow } from "../repositories/inbox-records.ts";
import { enter } from "./gate.ts";
import { Problem } from "./problem.ts";
import { describe, toCards } from "./requests.ts";
import type { Actor, Runtime } from "./runtime.ts";

function toNews(rows: Array<NewsRow>): Array<InboxNews> {
  const byThread = Map.groupBy(rows, ({ thread }) => thread.id);
  return [...byThread.values()].map((items) =>
    inboxNews.parse({
      thread: items[0]?.thread,
      items: items.map((item) => ({ ...item, at: item.at.toISOString() })),
    }),
  );
}

/** Oldest card first, because someone waits longest there. The newest news first. */
export function readInbox(
  { database }: Runtime,
  actor: Actor,
  workspaceId: string,
): Promise<Inbox> {
  return enter(database, { userId: actor.id, workspaceId }, async ({ records }) => {
    const waiting = await records.inbox.waiting(actor.id);
    const threads = new Map(waiting.map(({ id, thread }) => [id, thread]));
    const cards = await toCards(records, await records.requests.list([...threads.keys()]));
    return {
      waiting: cards.flatMap((card) => {
        const thread = threads.get(card.id);
        return thread ? [{ card, thread }] : [];
      }),
      news: toNews(await records.inbox.news(actor.id, NEWS_LIMIT)),
    };
  });
}

export function readRequest(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, requestId }: { workspaceId: string; requestId: string },
): Promise<InboxRequest> {
  return enter(database, { userId: actor.id, workspaceId }, async ({ records }) => {
    const card = await describe(records, requestId);
    const thread = await records.inbox.threadOf(requestId);
    if (!thread) {
      throw new Problem("not_found");
    }
    return { card, thread };
  });
}

export function markRead(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, conversationId }: { workspaceId: string; conversationId: string },
): Promise<null> {
  return enter(database, { userId: actor.id, workspaceId }, async ({ records }) => {
    if (!(await records.inbox.read(conversationId, actor.id))) {
      throw new Problem("not_found");
    }
    return null;
  });
}
