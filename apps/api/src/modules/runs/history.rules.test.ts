import { randomUUID } from "node:crypto";
import type { ModelMessage } from "ai";
import { describe, expect, it } from "vite-plus/test";
import { wordsIn } from "../search/search.rules.ts";
import { contextSize, usedBy } from "./context.rules.ts";
import { withoutOldReasoning } from "./history.rules.ts";
import { toMessages } from "./history.text.ts";
import { HAND_OFFS } from "./limits.rules.ts";
import { reasonToPause } from "./pause.rules.ts";
import type { RunEvent, Step } from "./runs.schemas.ts";

/** The model that wrote every step, unless one says otherwise. */
const SCRIPTED = { connectionId: randomUUID(), model: "scripted" };

const saved = (...events: Array<RunEvent>) =>
  events.map((event, index) => ({ position: index + 1, event, runId: "run" }));

const JAY = "00000000-0000-4000-8000-000000000001";
const MIRA = "00000000-0000-4000-8000-000000000002";
const question = (text = "Why?", by = JAY): RunEvent => ({
  kind: "question",
  content: { text, by, for: null, routineId: null, delegateTo: null, files: [], skills: [] },
});
const message = (text: string, by = JAY): RunEvent => ({
  kind: "message",
  content: {
    id: "m",
    text,
    by,
    for: null,
    routineId: null,
    delegateTo: null,
    files: [],
    skills: [],
  },
});
const note = (text: string, by: string, to: Array<string>): RunEvent => ({
  kind: "note",
  content: { id: "n", text, by, for: null, to, files: [] },
});
const continued = (text: string | null = null, claim = 1): RunEvent => ({
  kind: "continued",
  content: {
    id: "c",
    text,
    delegateTo: null,
    files: [],
    skills: [],
    reason: "worker_lost",
    claim,
    by: JAY,
  },
});
/** Began after everything before it, unless `seen` says otherwise. */
const step = (messages: Array<ModelMessage>, reported: Partial<Step> = {}): RunEvent => ({
  kind: "step",
  content: {
    messages,
    ...SCRIPTED,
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
type Decision = Extract<RunEvent, { kind: "decided" }>["content"]["decision"];
const decision = (made: Decision): RunEvent => ({
  kind: "decided",
  content: {
    requestId: MIRA,
    step: 2,
    call: 1,
    tool: "ask_person",
    by: JAY,
    for: null,
    routineId: null,
    decision: made,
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
const onDevice = (
  text: string,
  tokens = { input: 20 as number | null, output: 5 as number | null },
) => {
  const { connectionId: _, ...picked } = { ...SCRIPTED, deviceId: randomUUID() };
  const content: Step = {
    messages: [{ role: "assistant", content: text }],
    ...picked,
    harness: "scripted",
    session: null,
    instructions: 1,
    note: null,
    seen: 1_000_000,
    tokens,
    cost: null,
    milliseconds: 1,
    claim: 1,
  };
  return { kind: "step", content } satisfies RunEvent;
};
const waited = (hasStarted: boolean): RunEvent => ({
  kind: "waited",
  content: { deviceId: JAY, hasStarted },
});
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
    expect(reasonToPause(saved(...events), { claim: 1, handOffs: 0 }, 3)).toBe(reason);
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
    expect(reasonToPause(saved(question(), ...events), { claim: 1, handOffs: 0 }, 500)).toBe(
      reason,
    );
  });

  it.each([
    ["5 workers before the first step", [question()], 5, null],
    ["6 workers before the first step", [question()], 6, "worker_lost"],
    ["5 workers since a step", [question(), answer("", { claim: 3 })], 8, null],
    ["6 workers since a step", [question(), answer("", { claim: 3 })], 9, "worker_lost"],
    ["6 workers, but Continue in between", [question(), continued(null, 6)], 7, null],
    ["6 waits before the device ever began", [question(), ...times(6, waited(false))], 7, null],
    ["6 waits after it began", [question(), ...times(6, waited(true))], 7, "device_lost"],
    ["6 workers and a wait", [question(), waited(false)], 7, "worker_lost"],
  ])("for lost workers: %s", (_, events, claim, reason) => {
    expect(reasonToPause(saved(...events), { claim, handOffs: 0 }, 500)).toBe(reason);
  });
});

const started = (name: string, version = 1) => ({
  requires: [],
  id: name,
  name,
  version,
  text: `<skill name="${name}" version="${version}">Do ${name}</skill>`,
});
const asks = (text: string, ...skills: Array<ReturnType<typeof started>>): RunEvent => ({
  kind: "question",
  content: { text, by: JAY, for: null, routineId: null, delegateTo: null, skills, files: [] },
});
/** A step that loaded a skill, or one of its files. */
const loads = (name: string, version = 1, file?: string) =>
  step([
    {
      role: "assistant",
      content: [
        { type: "tool-call", toolCallId: name, toolName: "load_skill", input: { name, file } },
      ],
    },
    {
      role: "tool",
      content: [
        {
          type: "tool-result",
          toolCallId: name,
          toolName: "load_skill",
          output: {
            type: "json",
            value: {
              skill: { id: name, name, version },
              text: `Do ${name}`,
              ...(file ? { file } : { files: [] }),
            },
          },
        },
      ],
    },
  ]);

describe("the skills in a thread", () => {
  it("follow the words of whoever started them", () => {
    const [message] = toMessages(saved(asks("/report for May", started("report", 3))));
    expect(message?.content).toMatch(
      /^\/report for May\n\nFollow this skill.*<skill name="report" version="3">Do report<\/skill>$/su,
    );
  });

  it("stay word for word when a summary covers them, each once and in the newest version", () => {
    const events = saved(
      asks("/report for May", started("report")),
      loads("travel"),
      loads("notes", 1, "guide.md"),
      asks("/report again", started("report", 2)),
      answer("Done."),
      search("one"),
      summary("Did both.", 5),
      search("two"),
    );
    const messages = toMessages(events);
    expect(messages.slice(0, 2).map(({ content }) => content)).toEqual([
      "/report for May",
      "/report again",
    ]);
    const kept = String(messages[3]?.content);
    expect(kept.match(/<skill name="[a-z]+" version="\d">/gu)).toEqual([
      '<skill name="travel" version="1">',
      '<skill name="report" version="2">',
    ]);
    expect(kept).not.toContain("guide.md");
  });

  it("are the newest five after a summary", () => {
    const names = ["a", "b", "c", "d", "e", "f"];
    const events = saved(question(), ...names.map((name) => loads(name)), summary("All.", 7));
    const sent = JSON.stringify(toMessages(events));
    expect(names.filter((name) => sent.includes(`Do ${name}`))).toEqual(names.slice(1));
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
      { kind: "stopped", content: { text: "The launch", command: null } },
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

  it("says which command Stop ended, and what that had written", () => {
    const command = { id: "2-1", command: "make", output: "half", isWaiting: false };
    const after = (awaited: typeof command) =>
      toMessages(saved(question(), { kind: "stopped", content: { text: "", command: awaited } }));
    const [, note, ...rest] = after(command);
    expect(rest).toEqual([]);
    expect(note?.role).toBe("user");
    expect(note?.content).toMatch(
      /pressed Stop .* command 2-1\. The command was stopped\.\n\nhalf$/u,
    );
    expect(after({ ...command, isWaiting: true })[1]?.content).toContain("did not run");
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

describe("what the model gets in a shared thread", () => {
  const names = new Map([
    [JAY, "Jay Patel"],
    [MIRA, "Mira Klein"],
  ]);

  it("has the name of its author before everything a person said, in the order it was said", () => {
    const events = saved(
      question("What did we pay?"),
      message("In May.", MIRA),
      step([{ role: "assistant", content: "Fifty." }], { seen: 2 }),
      note("@Jay thanks", MIRA, [JAY]),
      continued("Go on"),
      continued(),
    );
    expect(toMessages(events, names).map(({ content }) => content)).toEqual([
      "Jay Patel: What did we pay?",
      "Mira Klein: In May.",
      "Fifty.",
      "Mira Klein to Jay Patel: @Jay thanks",
      "Jay Patel: Go on",
      "Jay Patel: Continue.",
    ]);
  });

  it("keeps the names when a summary replaces the steps", () => {
    const events = saved(
      question("What did we pay?"),
      step([{ role: "assistant", content: "Fifty." }]),
      message("And in June?", MIRA),
      summary("Fifty in May.", 2),
    );
    expect(toMessages(events, names).map(({ content }) => content)).toEqual([
      "Jay Patel: What did we pay?",
      expect.stringContaining("Fifty in May."),
      "Mira Klein: And in June?",
    ]);
  });

  it("has no names where only one person writes", () => {
    expect(toMessages(saved(question("Why?"))).map(({ content }) => content)).toEqual(["Why?"]);
  });
});

const after = (handOffs: number, ...events: Array<RunEvent>) =>
  reasonToPause(saved(...events), { claim: 1, handOffs }, 500);

describe("words of another agent", () => {
  const RESEARCH = "00000000-0000-4000-8000-000000000003";
  const said = { id: "a", text: "June is ready.", by: RESEARCH, for: JAY };
  const written: RunEvent = {
    kind: "message",
    content: { ...said, routineId: null, delegateTo: null, files: [], skills: [] },
  };
  const people = new Map([
    [JAY, "Jay"],
    [RESEARCH, "Research"],
  ]);

  it.each([false, true])("say whose they are and for whom it works (shared: %s)", (shared) => {
    const left: RunEvent = { kind: "note", content: { ...said, to: [], files: [] } };
    const events = saved(question(), written, left);
    expect(toMessages(events, people, shared).slice(1)).toMatchObject(
      times(2, written).map(() => ({
        content: 'Agent "Research", working for Jay: June is ready.',
      })),
    );
  });

  it("pause a run that agents handed on too often, until a person continues it", () => {
    expect(after(HAND_OFFS + 1, question(), written)).toBe("too_many_hand_offs");
    expect(after(HAND_OFFS, question(), written)).toBeNull();
    expect(after(HAND_OFFS + 1, question(), message("Hurry"))).toBeNull();
    expect(after(HAND_OFFS + 1, question(), written, continued())).toBeNull();
  });
});

describe("the words the search looks in", () => {
  it("are what people and agents wrote, never what a tool was asked or answered", () => {
    const [asked, found] = searches("salaries");
    const told: ModelMessage = { role: "assistant", content: "It is ready." };
    const events = [
      question("Why?"),
      message("Hurry"),
      note("@Mira look", JAY, [MIRA]),
      continued("Go on"),
      continued(),
      step([...(asked && found ? [asked, found] : []), told]),
      summary("So far", 2),
      decision({ kind: "answer", answers: [{ question: "Which month?", text: "May" }] }),
      decision({ kind: "decline", reason: "Too early" }),
      decision({ kind: "allow" }),
    ];
    expect(events.map(wordsIn)).toEqual([
      "Why?",
      "Hurry",
      "@Mira look",
      "Go on",
      "",
      "It is ready.",
      "",
      "Which month?\nMay",
      "Too early",
      "",
    ]);
  });
});

describe("words for a teammate", () => {
  it("name everyone they are for when the model reads them", () => {
    const names = new Map([
      [JAY, "Jay Patel"],
      [MIRA, "Mira Klein"],
      ["00000000-0000-4000-8000-000000000003", "Jay Park"],
    ]);
    const events = saved(
      note(
        "@Jay look",
        MIRA,
        [...names.keys()].filter((id) => id !== MIRA),
      ),
    );
    expect(toMessages(events, names).map(({ content }) => content)).toEqual([
      "Mira Klein to Jay Patel and Jay Park: @Jay look",
    ]);
    const own = saved(note("@Mira Klein myself", MIRA, [MIRA]));
    expect(toMessages(own, names).map(({ content }) => content)).toEqual([
      "Mira Klein to Mira Klein: @Mira Klein myself",
    ]);
  });
});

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
    expect(JSON.stringify(sent.find((it) => it.position === 4))).toContain("signed");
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
    [
      "some ran on a device",
      [onDevice("Yes."), onDevice("No.", nothing.tokens), answer("Done.")],
      { usd: 0.25, tokens: 50, isAtLeast: false },
    ],
    ["all ran on a device", [onDevice("Yes.")], { usd: null, tokens: 25, isAtLeast: false }],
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

describe("tool results saved after a step", () => {
  const mixed = step([
    {
      role: "assistant",
      content: ["list_agents", "delegate", "tasks"].map((toolName) => ({
        type: "tool-call",
        toolName,
        toolCallId: toolName,
        input: {},
      })),
    },
    {
      role: "tool",
      content: [
        {
          type: "tool-result",
          toolName: "list_agents",
          toolCallId: "list_agents",
          output: { type: "text", value: "Finance" },
        },
      ],
    },
  ]);
  const result = {
    kind: "result" as const,
    content: {
      step: 2,
      toolCallId: "delegate",
      tool: "delegate",
      output: "Handed over.",
      waitsFor: null,
    },
  };
  const report: RunEvent = {
    kind: "results",
    content: {
      done: [
        {
          taskId: "one",
          agent: JAY,
          state: "complete",
          title: "Figures",
          text: "Sales rose.",
          files: [],
        },
      ],
      waiting: [],
    },
  };
  it("pairs late receipts and a stopped call before the words that arrived in between", () => {
    const history = toMessages(
      saved(question(), mixed, message("New figures"), result, question("Again")),
    );
    expect(history.map((it) => it.role)).toEqual([
      "user",
      "assistant",
      "tool",
      "tool",
      "user",
      "user",
    ]);
    expect(history[3]?.content).toMatchObject([
      { toolCallId: "delegate", output: { value: "Handed over." } },
      { toolCallId: "tasks", output: { value: expect.stringContaining("Stopped") } },
    ]);
  });
  it("distinguishes a missing answer after dispatch from an unsent call", () => {
    const sent: RunEvent = {
      kind: "sent",
      content: { step: 2, toolCallId: "delegate", detail: null },
    };
    const history = toMessages(saved(question(), mixed, sent, question("Again")));
    expect(history[3]?.content).toMatchObject([
      { toolCallId: "delegate", output: { value: expect.stringContaining("It may have worked") } },
      { toolCallId: "tasks", output: { value: expect.stringContaining("Stopped") } },
    ]);
    expect(toMessages(saved(question(), mixed, sent, result))[3]?.content).toMatchObject([
      { output: { value: "Handed over." } },
      {},
    ]);
  });
  it("pairs a reused provider ID with its own step, never a later or missing answer", () => {
    const second: RunEvent = {
      kind: "result",
      content: { ...result.content, step: 4, output: "Second." },
    };
    const history = toMessages(saved(question(), mixed, result, mixed, second, mixed));
    const received = history.flatMap((it) =>
      it.role === "tool"
        ? it.content.filter((part) => part.type === "tool-result" && part.toolCallId === "delegate")
        : [],
    );
    expect(received).toMatchObject([
      { output: { value: "Handed over." } },
      { output: { value: "Second." } },
      { output: { value: expect.stringContaining("Stopped") } },
    ]);
  });
  it("keeps a call and its late receipt together on both sides of a summary", () => {
    const before = toMessages(saved(question(), mixed, result, report, summary("Earlier", 2)));
    expect(JSON.stringify(before)).not.toContain("toolCallId");
    expect(before.at(-1)).toMatchObject({
      isReport: true,
      content: expect.stringContaining("Sales rose."),
    });
    const after = toMessages(
      saved(
        question(),
        mixed,
        result,
        report,
        answer("OK"),
        mixed,
        { kind: "result", content: { ...result.content, step: 6 } },
        summary("Earlier", 5),
      ),
    );
    expect(JSON.stringify(after)).not.toContain("Sales rose.");
    expect(after.slice(-3).map((it) => it.role)).toEqual(["assistant", "tool", "tool"]);
    expect(after.at(-1)?.content).toMatchObject([{ output: { value: "Handed over." } }, {}]);
  });
});
