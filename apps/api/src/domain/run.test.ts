import { randomUUID } from "node:crypto";
import type { ModelMessage } from "ai";
import { describe, expect, it } from "vite-plus/test";
import { contextSize, reasonToPause, toMessages, usedBy, withoutOldReasoning } from "./run.ts";
import type { RunEvent, Step } from "./run.ts";

/** The model that wrote every step, unless one says otherwise. */
const SCRIPTED = { connectionId: randomUUID(), model: "scripted" };

const saved = (...events: Array<RunEvent>) =>
  events.map((event, index) => ({ position: index + 1, event, runId: "run" }));

const question = (text = "Why?"): RunEvent => ({ kind: "question", content: { text } });
const message = (text: string): RunEvent => ({ kind: "message", content: { id: "m", text } });
const continued = (text: string | null = null, claim = 1): RunEvent => ({
  kind: "continued",
  content: { id: "c", text, reason: "worker_lost", claim },
});
/** Began after everything before it, unless `seen` says otherwise. */
const step = (messages: Array<ModelMessage>, reported: Partial<Step> = {}): RunEvent => ({
  kind: "step",
  content: {
    messages,
    ...SCRIPTED,
    instructions: 1,
    seen: 1_000_000,
    tokens: { input: 20, output: 5 },
    cost: 0.25,
    milliseconds: 1,
    claim: 1,
    ...reported,
  },
});
const summary = (text: string, upTo: number, reported: Partial<Step> = {}): RunEvent => ({
  kind: "summary",
  content: {
    text,
    upTo,
    ...SCRIPTED,
    tokens: { input: 20, output: 5 },
    cost: 0.25,
    milliseconds: 1,
    claim: 1,
    ...reported,
  },
});

/** The messages of a step that searched for these. */
const searches = (...queries: Array<string>): Array<ModelMessage> => [
  {
    role: "assistant",
    content: queries.map((query) => ({
      type: "tool-call",
      toolCallId: query,
      toolName: "search_pages",
      input: { query },
    })),
  },
  {
    role: "tool",
    content: queries.map((query) => ({
      type: "tool-result",
      toolCallId: query,
      toolName: "search_pages",
      output: { type: "text", value: "Found " + query },
    })),
  },
];
const search = (...queries: Array<string>) => step(searches(...queries));
const answer = (text: string, reported?: Partial<Step>) =>
  step([{ role: "assistant", content: text }], reported);
const times = (count: number, event: RunEvent) => Array.from({ length: count }, () => event);

describe("a run pauses", () => {
  const steps = (count: number) =>
    Array.from({ length: count }, (_, index) => search("page " + index));

  it.each([
    ["one step below the limit", [question(), ...steps(2)], null],
    ["at the limit", [question(), ...steps(3)], "too_many_steps"],
    ["after Continue", [question(), ...steps(2), continued(), ...steps(2)], null],
    [
      "at the limit after Continue",
      [question(), ...steps(2), continued(), ...steps(3)],
      "too_many_steps",
    ],
  ])("for too many steps: %s", (_, events, reason) => {
    expect(reasonToPause(saved(...events), 1, 3)).toBe(reason);
  });

  const same = search("again");
  it.each([
    ["19 times", times(19, same), null],
    ["20 times", times(20, same), "repeated_call"],
    ["20 times and then another call", [...times(20, same), search("other")], null],
    ["another call in between", [...times(10, same), search("other"), ...times(10, same)], null],
    ["a message in between", [...times(10, same), message("Hurry"), ...times(10, same)], null],
    ["Continue in between", [...times(10, same), continued(), ...times(10, same)], null],
    ["two calls in each step", times(20, search("one", "two")), "repeated_call"],
    ["one of two calls differs", [...times(19, search("one", "two")), search("one", "2")], null],
    ["answers, which call nothing", times(20, answer("Yes.")), null],
  ])("for the same call: %s", (_, events, reason) => {
    expect(reasonToPause(saved(question(), ...events), 1, 500)).toBe(reason);
  });

  it.each([
    ["5 workers before the first step", [question()], 5, null],
    ["6 workers before the first step", [question()], 6, "worker_lost"],
    ["5 workers since a step", [question(), answer("", { claim: 3 })], 8, null],
    ["6 workers since a step", [question(), answer("", { claim: 3 })], 9, "worker_lost"],
    ["6 workers, but Continue in between", [question(), continued(null, 6)], 7, null],
  ])("for lost workers: %s", (_, events, claim, reason) => {
    expect(reasonToPause(saved(...events), claim, 500)).toBe(reason);
  });
});

describe("what the model gets", () => {
  it("has what the person said during a step after that step", () => {
    const events = saved(
      question(),
      message("Only 2026"),
      step([{ role: "assistant", content: "Looking" }], { seen: 1 }),
    );
    expect(toMessages(events)).toEqual([
      { role: "user", content: "Why?", position: 1 },
      { role: "assistant", content: "Looking", position: 3 },
      { role: "user", content: "Only 2026", position: 2 },
    ]);
  });

  it("points out the same call at the third time, once", () => {
    const events = saved(question(), ...times(5, search("again")));
    const said = toMessages(events).filter(({ role }) => role === "user");
    expect(said).toEqual([
      { role: "user", content: "Why?", position: 1 },
      { role: "user", content: expect.stringContaining("3 times in a row"), position: 4 },
    ]);
  });

  it("has every word of the person, then the summary, then only newer steps", () => {
    const events = saved(
      question("First?"),
      search("one"),
      message("Hurry"),
      search("two"),
      answer("Third step."),
      summary("Took two.", 4),
      question("Second?"),
    );
    expect(toMessages(events)).toEqual([
      { role: "user", content: "First?", position: 1 },
      { role: "user", content: "Hurry", position: 3 },
      expect.objectContaining({
        role: "user",
        content: expect.stringContaining("<summary>\nTook two.\n</summary>"),
        position: 6,
      }),
      { role: "assistant", content: "Third step.", position: 5 },
      { role: "user", content: "Second?", position: 7 },
    ]);
  });

  it("uses only the latest summary", () => {
    const events = saved(
      question(),
      search("one"),
      summary("Took one.", 2),
      search("two"),
      answer("Third step."),
      summary("Took both.", 4),
    );
    const sent = JSON.stringify(toMessages(events));
    expect(sent).toContain("Took both.");
    expect(sent).not.toMatch(/Took one|Found/u);
  });

  it("has the text of a stopped run as the model's own, and Continue without words", () => {
    const events = saved(
      question(),
      { kind: "stopped", content: { text: "The launch" } },
      question("Shorter?"),
      continued(),
      continued("In French"),
    );
    expect(toMessages(events)).toEqual([
      { role: "user", content: "Why?", position: 1 },
      { role: "assistant", content: "The launch", position: 2 },
      { role: "user", content: "Shorter?", position: 3 },
      { role: "user", content: "Continue.", position: 4 },
      { role: "user", content: "In French", position: 5 },
    ]);
  });
});

const thoughtFor = (length: number) =>
  step([{ role: "assistant", content: [{ type: "reasoning", text: "x".repeat(length) }] }]);

/** The size of the next request, when it is for run `runId`. */
const sizeFor = (runId: string, ...events: Array<RunEvent>) => {
  const kept = withoutOldReasoning(saved(...events), { runId, model: SCRIPTED });
  return contextSize(saved(...events), kept, toMessages(kept));
};
const sizeOf = (...events: Array<RunEvent>) => sizeFor("run", ...events);

describe("reasoning", () => {
  const thought: ModelMessage = {
    role: "assistant",
    content: [
      { type: "reasoning", text: "Hidden", providerOptions: { endpoint: { id: "r" } } },
      { type: "text", text: "Seen" },
      {
        type: "tool-call",
        toolCallId: "t",
        toolName: "search_pages",
        input: {},
        providerOptions: { endpoint: { thoughtSignature: "signed" } },
      },
    ],
  };
  const rows = [
    { runId: "earlier", position: 2, event: step([thought]) },
    { runId: "current", position: 3, event: question("Then?") },
    { runId: "current", position: 4, event: step([thought]) },
    { runId: "current", position: 5, event: step([thought], { model: "other" }) },
    { runId: "current", position: 6, event: step([thought], { connectionId: randomUUID() }) },
  ];
  const sent = toMessages(withoutOldReasoning(rows, { runId: "current", model: SCRIPTED }));

  it("stays only with steps of the current answer, and of its model at its endpoint", () => {
    expect(
      sent.flatMap(({ position, content }) =>
        JSON.stringify(content).includes("Hidden") ? [position] : [],
      ),
    ).toEqual([4]);
  });

  it("leaves out thought signatures, and keeps the text and the tool calls", () => {
    expect(sent[0]).toMatchObject({
      content: [
        { type: "text", text: "Seen" },
        { type: "tool-call", toolCallId: "t", providerOptions: {} },
      ],
    });
    expect(JSON.stringify(sent[0])).not.toContain("signed");
    expect(JSON.stringify(sent[2])).toContain("signed");
  });
});

describe("the size of the next request", () => {
  /** Ten tokens, with the quotation marks around it. */
  const TEN = "x".repeat(38);

  it("is what the endpoint counted and an estimate of what came after it", () => {
    const tokens = { input: 1000, output: 200 };
    expect(sizeOf(question("Why?"), answer("Yes.", { tokens }))).toBe(1200);
    expect(sizeOf(question("Why?"), answer("Yes.", { tokens }), question(TEN))).toBe(1210);
    // 400 more characters in a result are 100 more tokens.
    const sizeWith = (value: string) => {
      const [call, result] = [
        { type: "tool-call" as const, toolCallId: "1", toolName: "search_pages", input: {} },
        { type: "tool-result" as const, toolCallId: "1", toolName: "search_pages" },
      ];
      return sizeOf(
        question(),
        step([
          { role: "assistant", content: [call] },
          { role: "tool", content: [{ ...result, output: { type: "text", value } }] },
        ]),
      );
    };
    expect(sizeWith("x".repeat(401)) - sizeWith("x")).toBe(100);
  });

  it("leaves out the reasoning that the endpoint counted and the next question does not get", () => {
    const tokens = { input: 1000, output: 200 };
    const sizes = (runId: string) =>
      [400, 800].map((length) =>
        sizeFor(runId, question(), thoughtFor(length), answer("Yes.", { tokens })),
      );
    const [short = 0, long = 0] = sizes("next");
    expect(short).toBeLessThan(1100);
    expect(short - long).toBe(100);
    // While the answer is under way, the model gets it all again.
    expect(sizes("run")).toEqual([1200, 1200]);
  });

  it("is an estimate of everything when the endpoint counts nothing", () => {
    const tokens = { input: null, output: null };
    expect(sizeOf(question(TEN), answer(TEN, { tokens }))).toBe(20);
  });

  it("does not use what the endpoint counted before a summary", () => {
    const tokens = { input: 5000, output: 200 };
    const events = [question(), answer("Yes.", { tokens }), summary("Took it.", 2, { tokens })];
    expect(sizeOf(...events)).toBeLessThan(100);
  });
});

describe("what a run used", () => {
  const nothing = { tokens: { input: null, output: null }, cost: null };

  it.each([
    [
      "every request was charged",
      [answer("Yes."), summary("Took it.", 2)],
      { usd: 0.5, tokens: 50, isAtLeast: false },
    ],
    [
      "one had no charge",
      [answer("Yes."), answer("No.", { cost: null })],
      { usd: null, tokens: 50, isAtLeast: false },
    ],
    [
      "one reported nothing",
      [answer("Yes."), answer("No.", nothing)],
      { usd: null, tokens: 25, isAtLeast: true },
    ],
    ["there was no request", [], { usd: null, tokens: 0, isAtLeast: false }],
  ])("when %s", (_, events, used) => {
    expect(usedBy(saved(question(), ...events), false)).toEqual(used);
  });

  it("is a minimum when a request was cut off", () => {
    expect(usedBy(saved(question(), answer("Yes.")), true)).toEqual({
      usd: 0.25,
      tokens: 25,
      isAtLeast: true,
    });
  });
});
