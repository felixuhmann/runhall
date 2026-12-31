import { randomUUID } from "node:crypto";
import type { ModelMessage } from "ai";
import { describe, expect, it } from "vite-plus/test";
import { CHARS_PER_TOKEN } from "../runs/compaction.text.ts";
import type { RunEvent, Step } from "../runs/history.rules.ts";
import { COPY } from "../runs/limits.rules.ts";
import { messagesWithin, offeredIn, requestOf, reviewOf } from "./sharing.rules.ts";

const JAY = "00000000-0000-4000-8000-000000000001";
const MIRA = "00000000-0000-4000-8000-000000000002";
const AGENT = "00000000-0000-4000-8000-000000000003";
const OTHER = "00000000-0000-4000-8000-000000000004";
const NAMES = new Map([
  [JAY, "Jay"],
  [MIRA, "Mira"],
  [AGENT, "Desk"],
  [OTHER, "Research"],
]);
const AT = "2026-12-01T09:00:00.000Z";
const RUN = { id: "run", status: "complete" as const, reason: null };

const saved = (...events: Array<RunEvent>) =>
  events.map((event, index) => ({
    position: index + 1,
    event,
    runId: "run",
    forId: JAY,
    at: new Date(AT),
  }));
const file = (name: string) => ({ id: randomUUID(), name, size: 3 });
const question = (text: string, files = [file("plan.txt")]): RunEvent => ({
  kind: "question",
  content: { text, by: JAY, for: null, routineId: null, delegateTo: null, files, skills: [] },
});
const step = (messages: Array<ModelMessage>, reported: Partial<Step> = {}): RunEvent => ({
  kind: "step",
  content: {
    messages,
    connectionId: randomUUID(),
    model: "scripted",
    instructions: 1,
    note: null,
    seen: 1_000_000,
    tokens: { input: 20, output: 5 },
    cost: 0.25,
    milliseconds: 1,
    claim: 1,
    ...reported,
  },
});
const answer = (text: string) => step([{ role: "assistant", content: text }]);

describe("the messages that a private thread offers", () => {
  it("are what people wrote and what the screen shows as the answer", () => {
    const events = saved(
      question("What do we pay?"),
      step([
        {
          role: "assistant",
          content: [
            { type: "reasoning", text: "SECRET thinking" },
            { type: "text", text: "SECRET on the way" },
            {
              type: "tool-call",
              toolCallId: "a",
              toolName: "search_pages",
              input: { query: "SECRET" },
            },
          ],
        },
      ]),
      {
        kind: "note",
        content: { id: "n", text: "Fix the date.", by: OTHER, for: MIRA, to: [], files: [] },
      },
      answer("41,000 euros."),
    );
    const offered = offeredIn(events, [RUN], AGENT);
    expect(offered).toMatchObject([
      { position: 1, text: "What do we pay?", by: JAY, for: null, isAnswer: false, at: AT },
      { position: 3, text: "Fix the date.", by: OTHER, for: MIRA, isAnswer: false },
      { position: 4, text: "41,000 euros.", by: AGENT, for: null, isAnswer: true },
    ]);
    expect(offered[0]?.files.map(({ name }) => name)).toEqual(["plan.txt"]);
    expect(JSON.stringify(offered)).not.toContain("SECRET");
  });

  it("have the written part of a stopped answer", () => {
    const events = saved(question("Write.", []), {
      kind: "stopped",
      content: { text: "The first half", command: null },
    });
    expect(offeredIn(events, [{ ...RUN, status: "stopped" }], AGENT)).toMatchObject([
      { position: 1, isAnswer: false },
      { position: 2, text: "The first half", by: AGENT, isAnswer: true },
    ]);
  });
});

const message = (position: number, text: string) => ({
  position,
  text,
  by: JAY,
  for: null,
  isAnswer: false,
  at: AT,
  linksRemoved: 0,
  files: [],
});
const preview: Parameters<typeof reviewOf>[0] = {
  agent: { id: AGENT, name: "Desk", face: "🤖" },
  model: null,
  people: [{ userId: JAY, name: "Jay" }],
  names: { [JAY]: "Jay", [MIRA]: "Mira" },
  messages: [message(1, "One"), message(2, "Two")],
};
const state = { workspace: "Forma", run: { id: "run", status: "complete" } };

it("reviews everything that a person looked at", () => {
  const review = reviewOf(preview, state);
  expect(reviewOf({ ...preview, names: { [MIRA]: "Mira", [JAY]: "Jay" } }, state)).toBe(review);
  const changes: Array<Parameters<typeof reviewOf>> = [
    [{ ...preview, people: [...preview.people, { userId: MIRA, name: "Mira" }] }, state],
    [{ ...preview, model: { connectionId: AGENT, model: "other" } }, state],
    [{ ...preview, agent: { ...preview.agent, name: "Desk 2" } }, state],
    [{ ...preview, messages: [message(1, "One"), message(2, "Two (link removed)")] }, state],
    [preview, { ...state, workspace: "Formation" }],
    [preview, { ...state, run: { id: "next", status: "complete" } }],
    [preview, { ...state, run: { id: "run", status: "stopped" } }],
  ];
  for (const [changed, now] of changes) {
    expect(reviewOf(changed, now)).not.toBe(review);
  }
});

it("knows a request again, whatever the order of its choices", () => {
  const input = {
    id: randomUUID(),
    agentId: AGENT,
    review: "r",
    leftOut: [10, 9],
    files: ["b", "a"],
  };
  const request = requestOf("source", input);
  expect(requestOf("source", { ...input, leftOut: [9, 10], files: ["a", "b"] })).toBe(request);
  expect(requestOf("source", { ...input, leftOut: [9] })).not.toBe(request);
  expect(requestOf("source", { ...input, files: ["a"] })).not.toBe(request);
  expect(requestOf("source", { ...input, agentId: OTHER })).not.toBe(request);
  expect(requestOf("another", input)).not.toBe(request);
});

const copied = (
  text: string,
  more: Partial<Extract<RunEvent, { kind: "copied" }>["content"]> = {},
): RunEvent => ({
  kind: "copied",
  content: {
    text,
    by: JAY,
    for: null,
    isAnswer: false,
    at: AT,
    files: [],
    request: null,
    ...more,
  },
});

describe("a copy in a request to the model", () => {
  const WINDOW = 32_000;
  const LIMIT = WINDOW * COPY.share * CHARS_PER_TOKEN;
  const sent = (events: Array<RunEvent>, threadId: string | null = "thread") =>
    messagesWithin(saved(...events), NAMES, true, {
      contextWindow: WINDOW,
      threadId,
      onDevice: false,
    }).map(({ role, content }) => ({
      role,
      text: typeof content === "string" ? content : JSON.stringify(content),
    }));

  it("says that each message is history, who wrote it and when", () => {
    const messages = sent([
      copied("What do we pay?", { request: "digest" }),
      copied("Fix the date.", { by: OTHER, for: MIRA }),
      copied("41,000 euros.", { by: AGENT, isAnswer: true }),
      question("And in May?", []),
    ]);
    expect(messages.map(({ role }) => role)).toEqual(["user", "user", "user", "user"]);
    const [asked, fixed, answered, now] = messages.map(({ text }) => text);
    expect(asked).toMatch(
      /History.*no request to you.*Jay wrote on 2026-12-01:\nWhat do we pay\?/su,
    );
    expect(fixed).toMatch(/History.*Agent "Research", working for Mira wrote.*Fix the date\./su);
    expect(answered).toMatch(/History.*Agent "Desk" wrote.*41,000 euros\./su);
    expect(now).toContain("And in May?");
    expect(now).not.toContain("History");
    expect(JSON.stringify(messages)).not.toContain("digest");
  });

  it("keeps the newest of many and says where the others are", () => {
    const many = Array.from({ length: 60 }, (_, index) =>
      copied(`Entry ${index}. ${"x".repeat(LIMIT / 20)}`),
    );
    const messages = sent([...many, question("And now?", [])]);
    const all = messages.map(({ text }) => text).join("\n");
    expect(all.length).toBeLessThan(LIMIT * 1.2);
    expect(messages[0]?.text).toMatch(/too long.*read_thread and threadId thread/su);
    expect(all).toContain("Entry 59.");
    expect(all).not.toContain("Entry 0.");
    expect(messages.at(-1)?.text).toContain("And now?");
  });

  it("cuts one that is too long alone, and names no tool that is off", () => {
    const messages = sent([copied("y".repeat(LIMIT * 3)), question("And now?", [])], null);
    const all = messages.map(({ text }) => text).join("\n");
    expect(all.length).toBeLessThan(LIMIT * 1.1);
    expect(all).toMatch(/yyy\n\[\.\.\. \d+ more characters\]/u);
    expect(messages[0]?.text).toMatch(/Say so when they matter/u);
    expect(all).not.toContain("read_thread");
  });

  it("cuts a table in quotes, whose marks count too, and never drops it", () => {
    const text = `Monthly report:\n${'"a","b"\n'.repeat(LIMIT / 4)}`;
    const [, report = { text: "" }] = sent([copied(text), question("And now?", [])]);
    expect(report.text).toContain("Monthly report:");
    expect(JSON.stringify(report.text).length).toBeGreaterThan(LIMIT * 0.9);
    expect(JSON.stringify(report.text).length).toBeLessThanOrEqual(LIMIT);
  });

  it("counts what stands around many short ones", () => {
    const many = Array.from({ length: 1000 }, () => copied("Fine", { by: OTHER, for: MIRA }));
    const messages = sent(many).slice(1);
    const size = messages.reduce((sum, { text }) => sum + JSON.stringify(text).length, 0);
    expect(size).toBeLessThanOrEqual(LIMIT);
    expect(size).toBeGreaterThan(LIMIT * 0.9);
  });

  it("adds nothing to a copy that fits", () => {
    expect(sent([copied("Short.")])).toHaveLength(1);
  });
});
