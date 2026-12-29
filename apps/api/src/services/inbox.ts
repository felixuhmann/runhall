import { inboxNews, issueNews, NEWS_LIMIT, salesNews, withNames } from "@company/shared";
import type {
  Inbox,
  InboxNews,
  InboxRequest,
  IssueNews,
  ReadInput,
  SalesNews,
} from "@company/shared";
import type { IssueNewsRow } from "../repositories/comment-records.ts";
import type { NewsRow } from "../repositories/inbox-records.ts";
import type { SalesNewsRow } from "../repositories/sales-activity-records.ts";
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

/** How a long comment begins. The inbox shows a few lines, so what the cut breaks is out of sight. */
const beginningOf = (text: string) =>
  text.length > 2000
    ? text
        .slice(0, 2000)
        .replace(/\s\S*$/u, "")
        .toWellFormed()
    : text;

const toItem = <Row extends { body: string | null; at: Date }>(
  { body, at, ...item }: Row,
  nameOf: (id: string) => string,
) => ({
  ...item,
  at: at.toISOString(),
  text: beginningOf(withNames(body ?? "", nameOf)),
});

function toIssueNews(rows: Array<IssueNewsRow>, nameOf: (id: string) => string): Array<IssueNews> {
  const byIssue = Map.groupBy(rows, ({ issue }) => issue.id);
  return [...byIssue.values()].map((items) =>
    issueNews.parse({
      issue: items[0]?.issue,
      items: items.map((item) => toItem(item, nameOf)),
    }),
  );
}

function toSalesNews(rows: Array<SalesNewsRow>, nameOf: (id: string) => string): Array<SalesNews> {
  const byTarget = Map.groupBy(rows, ({ about }) => about.id);
  return [...byTarget.values()].map((items) =>
    salesNews.parse({
      about: items[0]?.about,
      items: items.map((item) => toItem(item, nameOf)),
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
    const issues = await records.comments.news(actor.id, NEWS_LIMIT);
    const sales = await records.salesActivity.news(actor.id, NEWS_LIMIT);
    const cards = await toCards(records, await records.requests.list([...places.keys()]));
    return {
      waiting: cards.flatMap((card) => {
        const place = places.get(card.id);
        return place ? [{ card, thread: place.thread, isOrigin: place.isOrigin }] : [];
      }),
      news: toNews(entries.filter((entry) => entry.kind !== "request")),
      issues: toIssueNews(issues.rows, issues.nameOf),
      sales: toSalesNews(sales.rows, sales.nameOf),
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
