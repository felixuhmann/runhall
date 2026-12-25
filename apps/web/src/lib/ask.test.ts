import type { Conversation, Reply } from "@company/shared";
import { describe, expect, it } from "vite-plus/test";
import { activityOf, mergeConversation, threadOf } from "./ask.ts";

const question = { position: 1, kind: "question" as const, text: "Why?" };
const search = { kind: "search" as const, query: "launch", found: 1 };
const step = (position: number, reply: Partial<Reply>) => ({
  position,
  kind: "step" as const,
  text: "",
  lookups: [],
  ...reply,
});
const conversation = (
  events: Conversation["events"],
  run: Partial<Conversation["run"]> = {},
): Conversation => ({
  id: "4d1c5a4e-6f0c-4d0e-9d3b-0a4a3c1f7e11",
  events,
  run: { status: "running", reason: null, draft: null, used: null, ...run },
});

describe("merging an update", () => {
  const steps = [step(2, { lookups: [search] }), step(3, { text: "Done" })];

  it("keeps every event once and in order, whichever arrives first", () => {
    const all = conversation([question, ...steps]);
    const old = conversation([question]);
    const news = conversation(steps);
    expect(mergeConversation(undefined, all)).toEqual(all);
    expect(mergeConversation(old, news)).toEqual(all);
    expect(mergeConversation(news, old)).toEqual(all);
    expect(mergeConversation(all, news)).toEqual(all);
  });
});

describe("a thread", () => {
  const looked = step(2, { lookups: [search] });

  it("shows the last step of a complete run as the answer", () => {
    const events = [question, looked, step(3, { text: "Because." })];
    expect(threadOf(conversation(events, { status: "complete" }))).toMatchObject({
      question: "Why?",
      steps: [looked],
      answer: "Because.",
      partial: undefined,
    });
  });

  it("shows text without a tool call as an answer in progress", () => {
    const run = { draft: { text: "Bec", lookups: [], doing: null } };
    expect(threadOf(conversation([question, looked], run))).toMatchObject({
      steps: [looked],
      partial: "Bec",
    });
  });

  it("shows a step in progress below the finished ones", () => {
    const draft = { text: "Let me look.", lookups: [{ ...search, found: null }], doing: null };
    const thread = threadOf(conversation([question, looked], { draft }));
    expect(thread.steps).toEqual([looked, draft]);
    expect(thread.partial).toBeUndefined();
  });

  it("keeps what Stop cut off", () => {
    const stopped = { position: 3, kind: "stopped" as const, text: "Bec" };
    expect(
      threadOf(conversation([question, looked, stopped], { status: "stopped" })),
    ).toMatchObject({ answer: undefined, partial: "Bec" });
  });
});

const at = (draft: Reply | null) =>
  activityOf(conversation([], { draft: draft && { ...draft, doing: null } }).run);

describe("the activity", () => {
  it("names what happens now and stays the same while text arrives", () => {
    expect(at(null)).toBe("Thinking");
    expect(at({ text: "", lookups: [{ ...search, found: null }] })).toBe("Searching for “launch”");
    expect(at({ text: "Bec", lookups: [] })).toBe(at({ text: "Because", lookups: [] }));
  });
});
