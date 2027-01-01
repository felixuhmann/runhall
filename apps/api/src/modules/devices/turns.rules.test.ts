import type { LanguageModelV4Prompt } from "@ai-sdk/provider";
import { MAC } from "@company/shared";
import { describe, expect, it } from "vite-plus/test";
import { ASIDE, beginOf, onlyAnswers, repeatsCall } from "./turns.rules.ts";

const words = (text: string) => [{ type: "text" as const, text }];
const asked: LanguageModelV4Prompt = [{ role: "user", content: words("Hello") }];
const calls = (...ids: Array<string>): LanguageModelV4Prompt => [
  {
    role: "assistant",
    content: ids.map((toolCallId) => ({
      type: "tool-call" as const,
      toolCallId,
      toolName: "read_page",
      input: {},
    })),
  },
];
const results = (...ids: Array<string>): LanguageModelV4Prompt => [
  {
    role: "tool",
    content: ids.map((toolCallId) => ({
      type: "tool-result" as const,
      toolCallId,
      toolName: "read_page",
      output: { type: "text" as const, value: `of ${toolCallId}` },
    })),
  },
];

const step = (...ids: Array<string>) => ({
  kind: "step" as const,
  text: "",
  calls: ids.map((callId) => ({ callId, tool: "read_page", input: "{}" })),
  isLast: false,
  session: null,
  tokens: { input: null, output: null },
});
const begin = (prompt: LanguageModelV4Prompt, from: string | null) =>
  beginOf(
    "thread",
    { deviceId: "device", harness: "claude", model: "model" },
    {
      prompt: [{ role: "system", content: "Be brief" }, ...prompt],
      tools: [
        { type: "function", name: "read_page", inputSchema: {} },
        { type: "function", name: MAC, inputSchema: {} },
      ],
    },
    { ...ASIDE, from },
  );

describe("what a request adds to a turn", () => {
  const turn = { prompt: asked, last: new Set(["a", "b"]), isOver: false };

  it("is the results of the last step", () => {
    const answers = onlyAnswers(turn, [...asked, ...calls("a", "b"), ...results("a", "b")]);
    expect([...(answers?.keys() ?? [])]).toEqual(["a", "b"]);
  });

  it.each<[string, LanguageModelV4Prompt]>([
    ["a missing result", [...asked, ...calls("a", "b"), ...results("a")]],
    [
      "a new message",
      [
        ...asked,
        ...calls("a", "b"),
        ...results("a", "b"),
        { role: "user", content: words("Wait") },
      ],
    ],
    [
      "another beginning",
      [{ role: "user", content: words("Bye") }, ...calls("a", "b"), ...results("a", "b")],
    ],
    ["no step", asked],
  ])("does not go on with %s", (_what, prompt) => {
    expect(onlyAnswers(turn, prompt)).toBeNull();
  });

  it("does not go on in a turn that is over", () => {
    const prompt = [...asked, ...calls("a", "b"), ...results("a", "b")];
    expect(onlyAnswers({ ...turn, isOver: true }, prompt)).toBeNull();
  });
});

it("finds an ID that comes twice, in the turn or in one step", () => {
  expect(repeatsCall(new Set(["a"]), step("b", "c"))).toBe(false);
  expect(repeatsCall(new Set(["a"]), step("a"))).toBe(true);
  expect(repeatsCall(new Set(), step("b", "b"))).toBe(true);
});

describe("how a turn begins", () => {
  it("has the instructions apart, and no tool that the harness has itself", () => {
    const { instructions, prompt, tools } = begin(asked, null);
    expect(instructions).toBe("Be brief");
    expect(prompt).toEqual(asked);
    expect(tools.map(({ name }) => name)).toEqual(["read_page"]);
  });

  it("goes on in a session only with something new after the last answer", () => {
    const answered: LanguageModelV4Prompt = [...asked, { role: "assistant", content: words("Hi") }];
    expect(begin([...answered, ...asked], "session").resume).toEqual({
      session: "session",
      from: 2,
    });
    expect(begin(answered, "session").resume).toBeNull();
    expect(begin([...answered, ...asked], null).resume).toBeNull();
  });
});
