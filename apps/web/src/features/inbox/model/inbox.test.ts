import type { Inbox, IssueNews, RoutineTrouble, SalesNews } from "@company/shared";
import { describe, expect, it } from "vite-plus/test";
import {
  describeDecision,
  describeNewsItem,
  nextPath,
  newsIn,
  pathsOf,
  rowOf,
  threadOfTrouble,
  wants,
  withoutSeen,
  withoutSeenWork,
} from "./inbox.ts";

const agent = { id: "a", name: "Finance", face: "🧮" };
const thread = (id: string) => ({ id, agentId: "a", name: id });
const waiting = (id: string, threadId: string): Inbox["waiting"][number] => ({
  card: {
    id,
    kind: "question",
    conversationId: threadId,
    threads: [],
    agent,
    tool: "ask_person",
    title: "Which month?",
    asked: null,
    since: "2026-12-27T09:00:00.000Z",
    state: "open",
    by: null,
    at: null,
    answers: null,
    allowance: null,
    isStillAllowed: false,
    routine: null,
    canAllowAlways: true,
    asksEachTime: false,
    connected: null,
    mac: null,
    isPublic: true,
    reason: null,
    result: null,
    isDone: null,
  },
  thread: thread(threadId),
  isOrigin: true,
  routineRun: null,
});
const inbox: Inbox = {
  waiting: [waiting("one", "t1"), waiting("two", "t1"), waiting("three", "t2")],
  news: [{ thread: thread("t3"), items: [] }],
  routines: [],
  issues: [],
  sales: [],
};
const request = (id: string) => `/w/w/inbox/requests/${id}`;

describe("the next entry", () => {
  const news = "/w/w/inbox/news/t3";
  it.each([
    ["is the one after it", request("one"), request("two")],
    ["is news after the last request", request("three"), news],
    ["is the first one after the last", news, request("one")],
    ["is the first one for an entry that is gone", request("gone"), request("one")],
  ])("%s", (_, path, next) => {
    expect(nextPath("w", inbox, path)).toBe(next);
  });

  it("is the one after it in the list that still had it", () => {
    const known = pathsOf("w", inbox);
    const without = (...ids: Array<string>) => ({
      ...inbox,
      waiting: inbox.waiting.filter(({ card }) => !ids.includes(card.id)),
    });
    expect(nextPath("w", without("two"), request("two"), known)).toBe(request("three"));
    expect(nextPath("w", without("one", "two"), request("one"), known)).toBe(request("three"));
    expect(
      nextPath(
        "w",
        { waiting: without("two").waiting, news: [], routines: [], issues: [], sales: [] },
        news,
        known,
      ),
    ).toBe(request("one"));
  });

  it("is the inbox when nothing else is left", () => {
    const last = {
      waiting: inbox.waiting.slice(0, 1),
      news: [],
      routines: [],
      issues: [],
      sales: [],
    };
    expect(nextPath("w", last, request("one"))).toBe("/w/w/inbox");
  });
});

it("says what was decided and how much is left", () => {
  expect(describeDecision({ state: "answered" }, 1)).toBe("Answered. 1 left.");
  expect(describeDecision({ state: "allowed" }, 2)).toBe("Allowed. 2 left.");
  expect(describeDecision({ state: "declined" }, 0)).toBe("Not allowed. Nothing else is waiting.");
});

it("says what a card wants without its title", () => {
  expect(wants({ agent, kind: "question" })).toBe("Finance asks you something");
  expect(wants({ agent, kind: "takeover" })).toBe("Finance asks you to take over");
  expect(wants({ agent, kind: "approval" })).toBe("Finance needs your permission");
});

const item = (at: string) => ({ kind: "flagged" as const, agent, line: "Ready", at });

describe("the news after a thread was seen", () => {
  const [old, late] = [item("2026-12-27T09:00:00.000Z"), item("2026-12-27T09:00:01.000Z")];
  const both: Inbox = {
    waiting: [],
    news: [
      { thread: thread("t1"), items: [late, old] },
      { thread: thread("t2"), items: [old] },
    ],
    routines: [],
    issues: [],
    sales: [],
  };

  it("leave out what was seen, and keep what came later and what is in other threads", () => {
    expect(withoutSeen(both, { t1: old.at }).news).toEqual([
      { thread: thread("t1"), items: [late] },
      { thread: thread("t2"), items: [old] },
    ]);
    expect(withoutSeen(both, { t1: late.at }).news).toEqual([
      { thread: thread("t2"), items: [old] },
    ]);
  });

  it("are all there again when nothing counts as seen", () => {
    expect(withoutSeen(both, { t1: "" })).toEqual(both);
  });
});

const news = (number: number, ...items: IssueNews["items"]): IssueNews => ({
  issue: { id: `i${number}`, number, title: "Invoice" },
  items,
});

const portal = { kind: "deal" as const, id: "d1", name: "Customer portal" };
const salesNews = (...items: SalesNews["items"]): SalesNews => ({ about: portal, items });

describe("the news of issues, deals and routines", () => {
  const by = { name: "Ana", face: null };
  const [early, late] = ["2026-12-27T09:00:00.000Z", "2026-12-27T09:00:02.000Z"];
  const comment = { kind: "comment" as const, by, text: "Look", isMention: false };
  const mixed: Inbox = {
    waiting: [],
    news: [{ thread: thread("t1"), items: [item("2026-12-27T09:00:01.000Z")] }],
    routines: [
      {
        routine: { id: "r1", name: "Weekly" },
        agent: { id: "a1", name: "Cleo", face: "🦊" },
        items: [
          {
            kind: "unavailable",
            cannotLook: false,
            reasons: ["Mail"],
            at: "2026-12-27T09:00:01.200Z",
          },
        ],
      },
    ],
    issues: [
      news(1, { ...comment, position: 3, at: late }, { ...comment, position: 2, at: early }),
      news(2, { ...comment, position: 9, at: early }),
    ],
    sales: [
      salesNews(
        { kind: "owner", by, position: 5, at: "2026-12-27T09:00:01.500Z" },
        { ...comment, position: 4, at: early },
      ),
    ],
  };

  it("stand between those of threads by their time", () => {
    expect(pathsOf("w", mixed)).toEqual([
      "/w/w/inbox/issues/1",
      "/w/w/inbox/deals/d1",
      "/w/w/inbox/routines/r1",
      "/w/w/inbox/news/t1",
      "/w/w/inbox/issues/2",
    ]);
  });

  it("have a row with what happened last, where, and who did it", () => {
    const rows = newsIn(mixed).map((it) => rowOf(it, "RUN"));
    expect(rows.map((it) => [it?.title, it?.about, it?.by.face, it?.at])).toEqual([
      ["Ana commented", "RUN-1 · Invoice", null, late],
      ["Ana made you the owner", "Customer portal", null, "2026-12-27T09:00:01.500Z"],
      ["Works without some of its tools", "Cleo · Weekly", "🦊", "2026-12-27T09:00:01.200Z"],
      ["Ready", "Finance · t1", "🧮", "2026-12-27T09:00:01.000Z"],
      ["Ana commented", "RUN-2 · Invoice", null, early],
    ]);
  });

  it("have no row once every item was seen", () => {
    expect(rowOf({ kind: "issue", ...news(1) }, "RUN")).toBeUndefined();
  });

  it("leave out what was seen, item by item, and nothing of other issues or threads", () => {
    const seen = (through: number) => withoutSeenWork(mixed, { i1: through });
    expect(seen(2)).toEqual({
      ...mixed,
      issues: [news(1, { ...comment, position: 3, at: late }), mixed.issues[1]],
    });
    expect(seen(3).issues).toEqual([mixed.issues[1]]);
    expect(seen(0)).toEqual(mixed);
    expect(withoutSeenWork(mixed, { d1: 4 })).toEqual({
      ...mixed,
      sales: [salesNews({ kind: "owner", by, position: 5, at: "2026-12-27T09:00:01.500Z" })],
    });
    expect(withoutSeenWork(mixed, { d1: 5 }).sales).toEqual([]);
  });

  it("say who did what", () => {
    const base = { by, at: early, position: 1 };
    expect(describeNewsItem({ ...base, ...comment, isMention: true })).toBe("Ana mentioned you");
    expect(describeNewsItem({ ...base, ...comment })).toBe("Ana commented");
    expect(describeNewsItem({ ...base, kind: "assigned" })).toBe("Ana assigned it to you");
    expect(describeNewsItem({ ...base, kind: "closed", to: "done" })).toBe("Ana moved it to Done");
    expect(describeNewsItem({ ...base, kind: "owner" })).toBe("Ana made you the owner");
  });
});

it("leads from the trouble of a routine to the newest thread that it has", () => {
  const at = "2026-12-27T09:00:00.000Z";
  const failed = (conversationId: string): RoutineTrouble => ({
    kind: "failed",
    conversationId,
    reason: "worker_lost",
    at,
  });
  const away: RoutineTrouble = {
    kind: "missed",
    because: "away",
    dueAt: at,
    computer: null,
    conversationId: null,
    at,
  };
  expect(threadOfTrouble([away, failed("t2"), failed("t1")])).toBe("t2");
  expect(threadOfTrouble([away])).toBeUndefined();
});
