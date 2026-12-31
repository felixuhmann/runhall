import { describe, expect, it } from "vite-plus/test";
import { findOlder, summaryMessage, summaryPrompt } from "./compaction.text.ts";
import type { Placed } from "./compaction.text.ts";

const said = (position: number, content: string): Placed => ({ role: "user", content, position });
/** A step that found this. */
const step = (position: number, value: string): Array<Placed> => {
  const call = { toolCallId: "call " + position, toolName: "search_pages" };
  return [
    {
      role: "assistant",
      content: [{ type: "tool-call", ...call, input: { query: "launch" } }],
      position,
    },
    {
      role: "tool",
      content: [{ type: "tool-result", ...call, output: { type: "text", value } }],
      position,
    },
  ];
};
/** Steps from position 2 on, after a question. */
const steps = (...results: Array<string>) =>
  results.flatMap((result, index) => step(index + 2, result));

describe("the steps that a summary replaces", () => {
  it("never include the newest, however long it is", () => {
    const long = "x".repeat(100_000);
    expect(findOlder([said(1, "Why?"), ...steps(long)])).toBeNull();
    expect(findOlder([said(1, "Why?"), ...steps(long, long)])?.upTo).toBe(2);
  });

  it("leave the newest and a quarter of all", () => {
    // Five of about the same size: a quarter has room for one more beside the newest.
    const results = ["one", "two", "six", "ten", "any"];
    const messages = [said(1, "Why?"), ...steps(...results)];
    expect(findOlder(messages)).toEqual({ older: messages.slice(0, 7), upTo: 4 });
  });

  it("are the same when the person wrote a lot", () => {
    const long = "x".repeat(2700);
    const messages = [
      said(1, long),
      ...steps("one", "two", "six", "ten"),
      said(6, long),
      ...step(7, "any"),
    ];
    expect(findOlder(messages)?.upTo).toBe(4);
  });

  it("leave at most 20,000 tokens beside the newest", () => {
    // Ten of 12,000 tokens. A quarter would have room for two more.
    const results = Array.from({ length: 10 }, () => "x".repeat(48_000));
    expect(findOlder([said(1, "Why?"), ...steps(...results)])?.upTo).toBe(9);
  });
});

describe("the request for a summary", () => {
  it("has the transcript with the number of each step", () => {
    const prompt = summaryPrompt([said(1, "Why?"), ...step(2, "Because.")], null);
    expect(prompt).toContain(
      [
        "<conversation>",
        "[User]: Why?",
        "",
        '[Step 2, tool call]: search_pages({"query":"launch"})',
        "",
        "[Step 2, tool result (search_pages)]: Because.",
        "</conversation>",
      ].join("\n"),
    );
    expect(prompt).not.toContain("previous");
  });

  it("hands on the previous summary once, apart from the transcript", () => {
    const older = [said(1, "Why?"), { ...summaryMessage("Took one."), position: 3 }];
    const prompt = summaryPrompt([...older, ...step(4, "Because.")], null);
    expect(prompt).toContain("<previous-summary>\nTook one.\n</previous-summary>");
    expect(prompt.split("Took one.")).toHaveLength(2);
  });

  it.each([
    ["without a known window", null, 2000, 500],
    ["in a small window", 100, 2000, 500],
    // Half of 40,000 characters, for two results.
    ["in a larger window", 10_000, 10_000, 1],
  ])("cuts long results %s", (_, contextWindow, kept, left) => {
    const older = [...step(2, "short"), ...step(3, "x".repeat(kept + left))];
    const prompt = summaryPrompt(older, contextWindow);
    expect(prompt).toContain(
      `: ${"x".repeat(kept)}\n[... ${left} more characters truncated]\n</conversation>`,
    );
    expect(prompt).toContain(": short\n");
  });

  it("cuts through an emoji without leaving half of it", () => {
    const prompt = summaryPrompt(step(2, "x".repeat(1999) + "🙂"), null);
    expect(prompt).toContain("x\uFFFD\n[... 1 more characters truncated]");
  });
});
