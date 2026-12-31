import { describe, expect, it } from "vite-plus/test";
import {
  mira,
  jay,
  question,
  search,
  step,
  first,
  second,
  conversation,
  threadOf,
} from "./conversations.fixtures.ts";
import { turnsOf } from "./turns.ts";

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
    const run = { draft: { text: "Bec", lookups: [], doing: null, command: null } };
    expect(threadOf(conversation([question, looked], run))).toMatchObject({
      entries: [looked],
      partial: "Bec",
    });
  });

  it("shows a step in progress below the finished ones", () => {
    const draft = {
      text: "Let me look.",
      lookups: [{ ...search, found: null }],
      doing: null,
      command: null,
    };
    const thread = threadOf(conversation([question, looked], { draft }));
    expect(thread?.entries).toEqual([looked, { ...draft, kind: "step" }]);
    expect(thread?.partial).toBeUndefined();
  });

  it("shows what was learned with its question, and who took it back later on", () => {
    const change = { of: "settings" as const, nameBefore: "Office", from: 1, to: 2 };
    const lesson = (position: number) => ({
      position,
      kind: "learned" as const,
      name: "Office",
      reason: "Asked",
      change,
    });
    const answer = step(4, { text: "Because." });
    const undone = { position: 8, kind: "undone" as const, lesson: 3, by: jay };
    // The second one came from a look back, after the answer.
    const events = [question, looked, lesson(3), answer, lesson(5)];
    const later = [{ ...question, position: 6 }, step(7, { text: "Fine." }), undone];
    const [one, two] = turnsOf({
      ...conversation([...events, ...later], { id: second.id, status: "complete" }),
      earlier: [{ ...first, status: "complete" }],
    });
    expect(one).toMatchObject({ entries: [looked], answer: "Because." });
    expect(one?.learned).toEqual([
      { ...lesson(3), undoneBy: jay },
      { ...lesson(5), undoneBy: null },
    ]);
    expect(two).toMatchObject({ entries: [], answer: "Fine.", learned: [] });
  });

  it("keeps each question with its own steps and answer", () => {
    const events = [
      question,
      looked,
      step(3, { text: "Because." }),
      {
        position: 4,
        kind: "question" as const,
        for: null,
        delegateTo: null,
        text: "Who decided?",
        by: mira,
        files: [],
        skills: [],
      },
      step(5, { lookups: [search] }),
      { position: 6, kind: "stopped" as const, change: null, text: "It was" },
      {
        position: 7,
        kind: "question" as const,
        for: null,
        delegateTo: null,
        text: "Well?",
        by: mira,
        files: [],
        skills: [],
      },
    ];
    const complete = { ...first, status: "complete" as const };
    const stopped = { ...second, status: "stopped" as const };
    const latest = { ...first, id: "33333333-6f0c-4d0e-9d3b-0a4a3c1f7e11" };
    expect(
      turnsOf({ ...conversation(events), earlier: [complete, stopped], run: latest }),
    ).toMatchObject([
      { run: complete, question: "Why?", entries: [looked], answer: "Because." },
      { run: stopped, question: "Who decided?", answer: undefined, partial: "It was" },
      { run: latest, question: "Well?", entries: [], answer: undefined, partial: undefined },
    ]);
  });

  it("keeps what Stop cut off", () => {
    const stopped = { position: 3, kind: "stopped" as const, change: null, text: "Bec" };
    expect(
      threadOf(conversation([question, looked, stopped], { status: "stopped" })),
    ).toMatchObject({ answer: undefined, partial: "Bec" });
  });
});
