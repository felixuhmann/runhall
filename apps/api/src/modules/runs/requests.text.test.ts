import type { ModelMessage } from "ai";
import { describe, expect, it } from "vite-plus/test";
import { openCalls } from "./history.rules.ts";
import { toMessages } from "./history.text.ts";
import {
  SWITCHED_OFF,
  answersMessage,
  declinedMessage,
  madeMessage,
  waiting,
} from "./requests.text.ts";
import type { RunEvent, Step } from "./runs.schemas.ts";
import { toScreen } from "./timeline.rules.ts";

const JAY = "00000000-0000-4000-8000-000000000001";
const [ONE, TWO] = ["00000000-0000-4000-8000-00000000000a", "00000000-0000-4000-8000-00000000000b"];
const names = new Map([[JAY, "Jay"]]);
const ENDPOINT = "00000000-0000-4000-8000-00000000000c";

const saved = (...events: Array<RunEvent>) =>
  events.map((event, index) => ({ position: index + 1, event }));
const reported = {
  connectionId: ENDPOINT,
  model: "scripted",
  tokens: { input: 1, output: 1 },
  cost: null,
  milliseconds: 1,
  claim: 1,
};
const question = (text = "Go"): RunEvent => ({
  kind: "question",
  content: { text, by: JAY, for: null, routineId: null, delegateTo: null, files: [], skills: [] },
});
const step = (messages: Array<ModelMessage>, seen = 1_000_000): RunEvent => {
  const content: Step = { ...reported, instructions: 1, messages, seen, note: null };
  return { kind: "step", content };
};
const makes = (...ids: Array<string>) =>
  step([
    {
      role: "assistant",
      content: ids.map((toolCallId) => ({
        type: "tool-call",
        toolName: "edit_page",
        toolCallId,
        input: {},
      })),
    },
  ]);
const says = (text: string, seen?: number) => step([{ role: "assistant", content: text }], seen);
const card = (requestId: string, call = 1, at = 2) => ({
  requestId,
  step: at,
  call,
  tool: "edit_page",
});
/** Without a card, the call did what it does. */
const result = (
  at: number,
  toolCallId: string,
  waitsFor: ReturnType<typeof card> | null = null,
): RunEvent => ({
  kind: "result",
  content: {
    step: at,
    toolCallId,
    tool: "edit_page",
    output: waitsFor ? waiting(waitsFor) : "Saved.",
    waitsFor,
  },
});
const allows = (of: ReturnType<typeof card>): RunEvent => ({
  kind: "decided",
  content: { ...of, by: JAY, for: null, routineId: null, decision: { kind: "allow" } },
});
const declines = (of: ReturnType<typeof card>, reason: string | null = null): RunEvent => ({
  kind: "decided",
  content: { ...of, by: JAY, for: null, routineId: null, decision: { kind: "decline", reason } },
});
const made = (of: ReturnType<typeof card>, refusal?: string): RunEvent => ({
  kind: "made",
  content: {
    ...of,
    toolCallId: "a",
    by: JAY,
    hasRun: refusal === undefined,
    output: refusal ?? "Saved the page.",
  },
});
const summary = (upTo: number): RunEvent => ({
  kind: "summary",
  content: { ...reported, text: "Earlier", upTo },
});

const idsIn = (message: ModelMessage | undefined, type: string) =>
  Array.isArray(message?.content)
    ? message.content.flatMap((part) =>
        part.type === type && "toolCallId" in part ? [part.toolCallId] : [],
      )
    : [];
/** Every call has exactly one result, in the message right after it. */
const expectPairs = (messages: Array<ModelMessage>) => {
  const results = messages.map((message) => idsIn(message, "tool-result"));
  const called = messages.map((message) => idsIn(message, "tool-call"));
  expect(results).toEqual([[], ...called.slice(0, -1)]);
};
const contents = (messages: Array<ModelMessage>) =>
  messages.map(({ content }) => (typeof content === "string" ? content : JSON.stringify(content)));

const readCall = (toolCallId: string) => ({
  type: "tool-call" as const,
  toolName: "read_page",
  toolCallId,
  input: {},
});
const shown = (event: RunEvent) => toScreen({ position: 3, event, runId: ENDPOINT, forId: JAY });

it("counts the calls of a step from 1, with those that are already answered", () => {
  const messages: Array<ModelMessage> = [
    { role: "assistant", content: [readCall("a"), readCall("b")] },
    {
      role: "tool",
      content: [
        {
          type: "tool-result",
          toolName: "read_page",
          toolCallId: "a",
          output: { type: "text", value: "Read." },
        },
      ],
    },
  ];
  expect(openCalls(messages)).toMatchObject([{ toolCallId: "b", call: 2 }]);
});

it("leads to a page only once it is saved", () => {
  expect(shown(result(2, "a", card(ONE)))).toMatchObject({ kind: "result", change: null });
  expect(shown(made(card(ONE), "Nothing was saved."))).toBeNull();
  const page = { id: TWO, title: "Plan", revision: 2, readers: "everyone" as const };
  const event = made(card(ONE));
  if (event.kind === "made") {
    event.content.output = { text: "Saved.", page };
  }
  expect(shown(event)).toMatchObject({
    kind: "result",
    change: { kind: "page", isNew: false, page: { id: TWO } },
  });
});

describe("a card in the history", () => {
  const asked = [question(), makes("a", "b"), result(2, "a", card(ONE)), result(2, "b")];

  it("answers its call at once, and what came of it follows where the agent learned it", () => {
    const before = toMessages(saved(...asked, says("It waits.")), names);
    expectPairs(before);
    expect(contents(before)[2]).toContain("Waiting for a person.");
    const after = toMessages(
      saved(...asked, says("It waits."), allows(card(ONE)), made(card(ONE))),
      names,
    );
    expectPairs(after);
    // Nothing the model saw before has changed.
    expect(after.slice(0, before.length)).toEqual(before);
    expect(after).toHaveLength(before.length + 1);
    expect(contents(after).at(-1)).toContain(
      "Jay allowed call 1 in step 2 (edit_page). Runhall made exactly that call, once. Do not make it again. Its result:\nSaved the page.",
    );
  });

  it("tells the reason of a decline after the answer it arrived in", () => {
    const history = contents(
      toMessages(saved(...asked, declines(card(ONE), "Wrong year"), says("It waits.", 4)), names),
    );
    expect(history.at(-2)).toBe("It waits.");
    expect(history.at(-1)).toContain("Jay did not allow call 1 in step 2 (edit_page).");
    expect(history.at(-1)).toContain("Jay wrote why: “Wrong year”");
  });

  it("gives answers under their questions as the words of a person, which a summary keeps", () => {
    const answers: RunEvent = {
      kind: "decided",
      content: {
        ...card(ONE),
        by: JAY,
        for: null,
        routineId: null,
        decision: { kind: "answer", answers: [{ question: "Which month?", text: "May" }] },
      },
    };
    const history = [...asked, says("It waits."), answers, says("Done.")];
    const words =
      "Jay answered your questions of call 1 in step 2:\nQuestion: Which month?\nAnswer: May";
    expect(contents(toMessages(saved(...history), names))).toContain(words);
    expect(contents(toMessages(saved(...history, says("More."), summary(7)), names))).toContain(
      words,
    );
  });

  it("stays named after a summary while it is open, and that never changes afterwards", () => {
    const history = [
      question(),
      makes("a", "b"),
      result(2, "a", card(ONE)),
      result(2, "b", card(TWO, 2)),
      says("They wait."),
      declines(card(TWO, 2)),
      says("Fine."),
      summary(7),
    ];
    const before = toMessages(saved(...history), names);
    expectPairs(before);
    const [still, ...others] = contents(before).filter((it) => it.includes("Still waiting"));
    expect(others).toEqual([]);
    expect(still).toContain("call 1 in step 2 (edit_page). Do not");
    const after = toMessages(
      saved(...history, says("Next."), allows(card(ONE)), made(card(ONE))),
      names,
    );
    expect(after.slice(0, before.length)).toEqual(before);
    expect(contents(after).at(-1)).toContain("Jay allowed call 1");
    // A later summary that replaces what came of a card no longer names it.
    const again = toMessages(
      saved(
        ...history,
        says("Next."),
        allows(card(ONE)),
        made(card(ONE)),
        says("Good."),
        summary(12),
      ),
      names,
    );
    expect(JSON.stringify(again)).not.toContain("Still waiting");
  });

  it("is always named by the call that opened it, also when a later one waits with it", () => {
    const [may, june] = [card(ONE), card(TWO, 2)];
    const history = [
      question(),
      makes("a", "b"),
      result(2, "a", may),
      result(2, "b", june),
      makes("c"),
      result(5, "c", june),
      says("They wait."),
      summary(7),
      declines(june),
      declines(may),
    ];
    const read = contents(toMessages(saved(...history), names));
    expect(read.find((it) => it.includes("Still waiting"))).toContain(
      "call 1 in step 2 (edit_page), call 2 in step 2 (edit_page). Do not",
    );
    expect(read.at(-2)).toContain("did not allow call 2 in step 2");
    expect(read.at(-1)).toContain("did not allow call 1 in step 2");
  });

  it("does not say that an allowed call ran when it did not", () => {
    const history = saved(...asked, allows(card(ONE)), made(card(ONE), SWITCHED_OFF));
    expect(contents(toMessages(history, names)).at(-1)).toContain(
      "Jay allowed call 1 in step 2 (edit_page), but it did not run. This tool is switched off for you. Nothing was changed.",
    );
  });

  it("keeps pairs when Stop came before the calls, and says that a card was closed", () => {
    const history = toMessages(
      saved(
        question(),
        makes("a", "b"),
        result(2, "a", card(ONE)),
        { kind: "closed", content: { ...card(ONE), because: "stopped" } },
        question("Again"),
      ),
      names,
    );
    expectPairs(history);
    expect(contents(history)[2]).toContain("Stopped before this ran.");
    expect(contents(history)[3]).toContain("was closed by Stop");
  });
});

it("never writes undefined for someone whose name nobody knows", () => {
  const call = { ...card(ONE), by: JAY, routineId: null };
  const nobody = new Map<string, string>();
  const answers = [{ question: "Which month?", text: "May" }];
  const texts = [null, TWO].map((id) =>
    answersMessage({ ...call, for: id, decision: { kind: "answer", answers } }, answers, nobody),
  );
  const decision = { kind: "decline" as const, reason: "Not now" };
  texts.push(
    declinedMessage({ ...call, for: null, decision }, "Not now", nobody),
    madeMessage({ ...call, toolCallId: "c", hasRun: true, output: "Saved." }, nobody),
    madeMessage({ ...call, toolCallId: "c", hasRun: false, output: "Too late." }, nobody),
  );
  expect(texts.join("\n")).not.toContain("undefined");
  expect(texts[1]).toContain('Agent "Someone", working for Someone answered');
});
