import { describe, expect, it } from "vite-plus/test";
import type { OfRun, RunEvent } from "./runs.schemas.ts";
import { historyFor } from "./step.rules.ts";

const JAY = "00000000-0000-4000-8000-000000000001";
const picked = { connectionId: "00000000-0000-4000-8000-00000000000c", model: "scripted" };
const spent = {
  ...picked,
  tokens: { input: 900, output: 50 },
  cost: null,
  milliseconds: 1,
  claim: 1,
};

const question = (text: string): RunEvent => ({
  kind: "question",
  content: { text, by: JAY, for: null, routineId: null, delegateTo: null, files: [], skills: [] },
});
const step = (text: string, seen: number): RunEvent => ({
  kind: "step",
  content: {
    ...spent,
    messages: [{ role: "assistant", content: text }],
    instructions: 1,
    note: null,
    seen,
  },
});
const thread: Array<OfRun> = [
  { position: 1, runId: "first", event: question("Hello") },
  { position: 2, runId: "first", event: step("Hi", 1) },
  { position: 3, runId: "second", event: question("And now?") },
];
const place = {
  runId: "second",
  picked,
  contextWindow: null,
  onDevice: false,
  names: new Map([[JAY, "Jay"]]),
  isShared: false,
  threadId: null,
  note: null,
};

describe("the thread as a request shows it", () => {
  it("puts the note about the person before the words that began this run", () => {
    const { messages } = historyFor(thread, {
      ...place,
      note: { person: "Jay", text: "Likes tea." },
    });
    expect(messages.map(({ position }) => position)).toEqual([1, 2, 3, 3]);
    expect(messages[2]?.content).toContain("Likes tea.");
    expect(messages[3]?.content).toBe("And now?");
  });

  it("is full near the end of the context window, and never without a known one", () => {
    expect(historyFor(thread, place).isFull).toBe(false);
    expect(historyFor(thread, { ...place, contextWindow: 1000 }).isFull).toBe(true);
    expect(historyFor(thread, { ...place, contextWindow: 100_000 }).isFull).toBe(false);
  });

  it("offers nothing to summarize right after a summary", () => {
    const summary: OfRun = {
      position: 4,
      runId: "second",
      event: { kind: "summary", content: { ...spent, text: "They said hello.", upTo: 2 } },
    };
    expect(historyFor([...thread, summary], place).older).toBeNull();
  });
});
