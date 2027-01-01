import { issueKey, statusName } from "@company/shared";
import type {
  ActivityTarget,
  Inbox,
  InboxItem,
  IssueNewsItem,
  RequestCard,
  RoutineTrouble,
  SalesNewsItem,
} from "@company/shared";
import { pauseText } from "@/features/chat/model/pauses";
import { manyCustomers } from "@/features/customers/model/names";
import { describeTrouble } from "@/features/routines/model/routines";

export const emptyInbox: Inbox = { waiting: [], news: [], routines: [], issues: [], sales: [] };

export const inboxPath = (workspaceId: string) => `/w/${workspaceId}/inbox`;
export const requestPath = (workspaceId: string, requestId: string) =>
  `${inboxPath(workspaceId)}/requests/${requestId}`;
export const newsPath = (workspaceId: string, conversationId: string) =>
  `${inboxPath(workspaceId)}/news/${conversationId}`;

export const issueNewsPath = (workspaceId: string, number: number) =>
  `${inboxPath(workspaceId)}/issues/${number}`;
export const salesNewsPath = (workspaceId: string, { kind, id }: ActivityTarget) =>
  `${inboxPath(workspaceId)}/${manyCustomers[kind]}/${id}`;

export const routineNewsPath = (workspaceId: string, routineId: string) =>
  `${inboxPath(workspaceId)}/routines/${routineId}`;

/** The news of threads, routines, issues, companies and deals in one list, the newest first. */
export const newsIn = ({ news, routines, issues, sales }: Inbox) =>
  [
    ...routines.map((it) => ({ kind: "routine" as const, ...it })),
    ...news.map((it) => ({ kind: "thread" as const, ...it })),
    ...issues.map((it) => ({ kind: "issue" as const, ...it })),
    ...sales.map((it) => ({ kind: "sales" as const, ...it })),
  ].toSorted((one, other) =>
    (other.items[0]?.at ?? "").localeCompare(one.items[0]?.at ?? "", "en"),
  );

/** All news of one thing. */
export type News = ReturnType<typeof newsIn>[number];

export function pathOfNews(workspaceId: string, news: News) {
  switch (news.kind) {
    case "thread":
      return newsPath(workspaceId, news.thread.id);
    case "routine":
      return routineNewsPath(workspaceId, news.routine.id);
    case "issue":
      return issueNewsPath(workspaceId, news.issue.number);
    case "sales":
      return salesNewsPath(workspaceId, news.about);
  }
}

/** In the order of the list: what waits, then the news. */
export const pathsOf = (workspaceId: string, inbox: Inbox) => [
  ...inbox.waiting.map(({ card }) => requestPath(workspaceId, card.id)),
  ...newsIn(inbox).map((news) => pathOfNews(workspaceId, news)),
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

/** Up to which news this person has seen each issue, company and deal, by its ID. */
export type SeenWork = Record<string, number>;

/** The same for the news of these. */
export function withoutSeenWork({ issues, sales, ...others }: Inbox, seen: SeenWork): Inbox {
  const fresh = <Item extends { position: number }>(id: string, items: Array<Item>) =>
    items.filter(({ position }) => position > (seen[id] ?? 0));
  return {
    ...others,
    issues: issues
      .map(({ issue, items }) => ({ issue, items: fresh(issue.id, items) }))
      .filter(({ items }) => items.length > 0),
    sales: sales
      .map(({ about, items }) => ({ about, items: fresh(about.id, items) }))
      .filter(({ items }) => items.length > 0),
  };
}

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

function wordsFor(state: RequestCard["state"]) {
  if (state === "answered") {
    return "Answered.";
  }
  return state === "allowed" ? "Allowed." : "Not allowed.";
}

/** The note after a decision, and how much is left. */
export function describeDecision({ state }: Pick<RequestCard, "state">, left: number) {
  return `${wordsFor(state)} ${left > 0 ? `${left} left.` : "Nothing else is waiting."}`;
}

export const describeItem = (item: InboxItem) =>
  item.kind === "flagged" ? item.line : pauseText(item.reason);

export function describeNewsItem(item: IssueNewsItem | SalesNewsItem) {
  const who = item.by.name;
  switch (item.kind) {
    case "comment":
      return `${who} ${item.isMention ? "mentioned you" : "commented"}`;
    case "assigned":
      return `${who} assigned it to you`;
    case "closed":
      return `${who} moved it to ${statusName[item.to]}`;
    case "owner":
      return `${who} made you the owner`;
    case "won":
      return `${who} won it${item.leads ? ", and you lead the project" : ""}`;
    case "lost":
      return `${who} lost it`;
  }
}

/** One row of the list: the newest that happened, where, and who did it. */
export function rowOf(news: News, issuePrefix: string) {
  switch (news.kind) {
    case "thread": {
      const [item] = news.items;
      return (
        item && {
          title: describeItem(item),
          about: `${item.agent.name} · ${news.thread.name}`,
          by: item.agent,
          at: item.at,
        }
      );
    }
    case "routine": {
      const [item] = news.items;
      return (
        item && {
          title: describeTrouble(item).line,
          about: `${news.agent.name} · ${news.routine.name}`,
          by: news.agent,
          at: item.at,
        }
      );
    }
    case "issue": {
      const [item] = news.items;
      return (
        item && {
          title: describeNewsItem(item),
          about: `${issueKey(issuePrefix, news.issue.number)} · ${news.issue.title}`,
          by: item.by,
          at: item.at,
        }
      );
    }
    case "sales": {
      const [item] = news.items;
      return (
        item && { title: describeNewsItem(item), about: news.about.name, by: item.by, at: item.at }
      );
    }
  }
}

/** The thread of the newest trouble that has one. */
export const threadOfTrouble = (items: Array<RoutineTrouble>) =>
  items.flatMap((item) =>
    "conversationId" in item && item.conversationId ? [item.conversationId] : [],
  )[0];
