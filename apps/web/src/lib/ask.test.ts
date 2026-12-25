import type { Conversation } from "@company/shared";
import { describe, expect, it } from "vite-plus/test";
import { activityOf, mergeConversation, mergeResponse, pauseOf, threadOf } from "./ask.ts";

const question = { position: 1, kind: "question" as const, text: "Why?" };
const search = { kind: "search" as const, query: "launch", found: 1 };
type Draft = NonNullable<Conversation["run"]["draft"]>;
const step = (position: number, reply: Partial<Omit<Draft, "doing">>) => ({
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

  it("leaves a run that is under way to its stream, because a response can be late", () => {
    const draft = { text: "", lookups: [], doing: "retrying" as const };
    const streamed = conversation([question], { draft });
    const late = conversation([question, ...steps]);
    expect(mergeResponse(streamed, late)).toEqual({ ...late, run: streamed.run });
    const paused = conversation([question], { status: "paused", reason: "model_failed" });
    expect(mergeResponse(paused, late)).toEqual(late);
    expect(mergeResponse(undefined, late)).toEqual(late);
  });
});

describe("a thread", () => {
  const looked = step(2, { lookups: [search] });

  it("shows the last step of a complete run as the answer", () => {
    const events = [question, looked, step(3, { text: "Because." })];
    expect(threadOf(conversation(events, { status: "complete" }))).toMatchObject({
      question: "Why?",
      entries: [looked],
      answer: "Because.",
      partial: undefined,
    });
  });

  it("shows text without a tool call as an answer in progress", () => {
    const run = { draft: { text: "Bec", lookups: [], doing: null } };
    expect(threadOf(conversation([question, looked], run))).toMatchObject({
      entries: [looked],
      partial: "Bec",
    });
  });

  it("shows a step in progress below the finished ones", () => {
    const draft = { text: "Let me look.", lookups: [{ ...search, found: null }], doing: null };
    const thread = threadOf(conversation([question, looked], { draft }));
    expect(thread.entries).toEqual([looked, { ...draft, kind: "step" }]);
    expect(thread.partial).toBeUndefined();
  });

  it("keeps what Stop cut off", () => {
    const stopped = { position: 3, kind: "stopped" as const, text: "Bec" };
    expect(
      threadOf(conversation([question, looked, stopped], { status: "stopped" })),
    ).toMatchObject({ answer: undefined, partial: "Bec" });
  });
});

describe("a long thread", () => {
  const message = { position: 3, kind: "message" as const, text: "Only this year" };
  const summary = { position: 5, kind: "summary" as const, text: "So far", upTo: 4 };
  const steps = [2, 4, 6].map((position) => step(position, { lookups: [search] }));
  const [first, second, third] = steps;
  const events = [question, ...steps, message, summary].toSorted((a, b) => a.position - b.position);

  it("shows messages in their place, and how many steps a summary stands for", () => {
    expect(threadOf(conversation(events)).entries).toEqual([
      first,
      message,
      second,
      { kind: "summary", text: "So far", count: 2 },
      third,
    ]);
  });

  it("shows the answer of the last step before the limit, until the run goes on", () => {
    const answered = [...events, step(7, { text: "Mostly." })];
    const paused = { status: "paused", reason: "too_many_steps" } as const;
    expect(threadOf(conversation(answered, paused)).answer).toBe("Mostly.");
    expect(threadOf(conversation(answered)).answer).toBeUndefined();
    expect(threadOf(conversation(answered)).entries.at(-1)).toMatchObject({ text: "Mostly." });
  });

  it("names the call that was repeated", () => {
    const run = { status: "paused", reason: "repeated_call" } as const;
    expect(pauseOf(conversation(events, run))).toBe(
      "Ask did the same thing 20 times in a row. Searching for “launch”.",
    );
  });
});

const at = (draft: Omit<Draft, "doing"> | null, doing: Draft["doing"] = null) =>
  activityOf(conversation([], { draft: draft && { ...draft, doing } }).run);

describe("the activity", () => {
  it("names what happens now and stays the same while text arrives", () => {
    expect(at(null)).toBe("Thinking");
    expect(at({ text: "", lookups: [{ ...search, found: null }] })).toBe("Searching for “launch”");
    expect(at({ text: "Bec", lookups: [] })).toBe(at({ text: "Because", lookups: [] }));
  });

  it("says when the model does not answer and when earlier steps are summarized", () => {
    const empty = { text: "", lookups: [] };
    expect(at(empty, "retrying")).toBe("The model is not answering. Trying again");
    expect(at(empty, "summarizing")).toBe("Summarizing earlier steps");
  });
});
