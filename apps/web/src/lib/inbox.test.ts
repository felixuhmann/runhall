import type { Inbox } from "@company/shared";
import { describe, expect, it } from "vite-plus/test";
import { describeDecision, nextPath, wants } from "./inbox.ts";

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
    isPublic: true,
    reason: null,
    result: null,
    isDone: null,
  },
  thread: thread(threadId),
});
const inbox: Inbox = {
  waiting: [waiting("one", "t1"), waiting("two", "t1"), waiting("three", "t2")],
  news: [{ thread: thread("t3"), items: [] }],
};
const request = (id: string) => `/w/w/inbox/requests/${id}`;

describe("the next entry", () => {
  it.each([
    ["is the one after it", request("one"), undefined, request("two")],
    ["is news after the last request", request("three"), undefined, "/w/w/inbox/news/t3"],
    ["is the first one after the last", "/w/w/inbox/news/t3", undefined, request("one")],
    ["is the first one for an entry that is gone", request("gone"), undefined, request("one")],
    ["leaves out a snoozed thread", request("one"), "t1", request("three")],
  ])("%s", (_, path, without, next) => {
    expect(nextPath("w", inbox, path, without)).toBe(next);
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
  expect(wants({ agent, kind: "approval" })).toBe("Finance needs your permission");
});
