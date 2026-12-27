import { inboxNews, NEWS_LIMIT } from "@company/shared";
import type { Inbox, InboxNews, InboxRequest, ReadInput } from "@company/shared";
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
  const request = { userId: actor.id, workspaceId, isSnapshot: true };
  return enter(database, request, async ({ records }) => {
    const entries = await records.inbox.entries(actor.id, NEWS_LIMIT);
    const places = new Map(
      entries.flatMap((entry) => (entry.kind === "request" ? [[entry.requestId, entry]] : [])),
    );
    const cards = await toCards(records, await records.requests.list([...places.keys()]));
    return {
      waiting: cards.flatMap((card) => {
        const place = places.get(card.id);
        return place ? [{ card, thread: place.thread, isOrigin: place.isOrigin }] : [];
      }),
      news: toNews(entries.filter((entry) => entry.kind !== "request")),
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
    const place = await records.inbox.placeOf(requestId);
    if (!place) {
      throw new Problem("not_found");
    }
    return { card, ...place };
  });
}

export function markRead(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, conversationId }: { workspaceId: string; conversationId: string },
  { through }: ReadInput,
): Promise<null> {
  return enter(database, { userId: actor.id, workspaceId }, async ({ records }) => {
    if (!(await records.inbox.read(conversationId, actor.id, through))) {
      throw new Problem("not_found");
    }
    return null;
  });
}
