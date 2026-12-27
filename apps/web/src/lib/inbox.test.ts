import type { Inbox } from "@company/shared";
import { describe, expect, it } from "vite-plus/test";
import { describeDecision, nextPath, pathsOf, wants, withoutSeen } from "./inbox.ts";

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
    canAllowAlways: true,
    asksEachTime: false,
    connected: null,
    isPublic: true,
    reason: null,
    result: null,
    isDone: null,
  },
  thread: thread(threadId),
  isOrigin: true,
});
const inbox: Inbox = {
  waiting: [waiting("one", "t1"), waiting("two", "t1"), waiting("three", "t2")],
  news: [{ thread: thread("t3"), items: [] }],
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
    expect(nextPath("w", { waiting: without("two").waiting, news: [] }, news, known)).toBe(
      request("one"),
    );
  });

  it("is the inbox when nothing else is left", () => {
    const last = { waiting: inbox.waiting.slice(0, 1), news: [] };
    expect(nextPath("w", last, request("one"))).toBe("/w/w/inbox");
  });
});

it("says what was decided and how much is left", () => {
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
