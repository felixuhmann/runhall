import { inboxNews, issueNews, NEWS_LIMIT, salesNews, withNames } from "@company/shared";
import type {
  Inbox,
  InboxNews,
  InboxRequest,
  IssueNews,
  ReadInput,
  RoutineNews,
  SalesNews,
} from "@company/shared";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { enter } from "../../database/gate.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { Problem } from "../../platform/problem.ts";
import type { IssueNewsRow } from "../issues/comments.repository.ts";
import type { RunRow } from "../routines/routines.repository.ts";
import { areFailures, troubleOf } from "../routines/routines.rules.ts";
import { describe, toCards } from "../runs/requests.service.ts";
import type { SalesNewsRow } from "../sales-activity/sales-activity.repository.ts";
import type { NewsRow } from "./inbox.repository.ts";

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

/**
 * The last runs of these routines, by the ID of each, and further back while all of them failed. What
 * someone has read is the trouble since the first failure, so that has to be there.
 */
async function untilFirstFailure(
  routines: WorkspaceRecords["routines"],
  ids: Array<string>,
  limit = 10,
): Promise<Map<string, Array<RunRow>>> {
  const runs = Map.groupBy(await routines.recent(ids, limit), ({ routineId }) => routineId);
  const failing = ids.filter((id) => {
    const last = runs.get(id) ?? [];
    return last.length >= limit && areFailures(last);
  });
  return failing.length > 0
    ? new Map([...runs, ...(await untilFirstFailure(routines, failing, limit * 10))])
    : runs;
}

/** What keeps the routines of this person from their work, read from their runs. */
async function routineNews({ routines }: WorkspaceRecords, userId: string) {
  const owned = await routines.ownedBy(userId);
  if (owned.length === 0) {
    return [];
  }
  const runs = await untilFirstFailure(
    routines,
    owned.map(({ id }) => id),
  );
  return owned
    .flatMap((routine): Array<RoutineNews> => {
      const items = troubleOf(routine, runs.get(routine.id) ?? []);
      const { id, name, agent } = routine;
      return items.length > 0 ? [{ routine: { id, name }, agent, items }] : [];
    })
    .toSorted((one, other) =>
      (other.items[0]?.at ?? "").localeCompare(one.items[0]?.at ?? "", "en"),
    )
    .slice(0, NEWS_LIMIT);
}

/** Oldest card first, because someone waits longest there. The newest news first. */
export function readInbox(
  { database, tools }: Runtime,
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
    const cards = await toCards(tools, records, await records.requests.list([...places.keys()]));
    return {
      waiting: cards.flatMap((card) => {
        const place = places.get(card.id);
        return place ? [{ card, thread: place.thread, isOrigin: place.isOrigin }] : [];
      }),
      news: toNews(entries.filter((entry) => entry.kind !== "request")),
      issues: toIssueNews(issues.rows, issues.nameOf),
      sales: toSalesNews(sales.rows, sales.nameOf),
      routines: await routineNews(records, actor.id),
    };
  });
}

export function readRequest(
  { database, tools }: Runtime,
  actor: Actor,
  { workspaceId, requestId }: { workspaceId: string; requestId: string },
): Promise<InboxRequest> {
  return enter(database, { userId: actor.id, workspaceId }, async ({ records }) => {
    const card = await describe(tools, records, requestId);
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
