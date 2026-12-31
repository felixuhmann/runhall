import { expect, it } from "vite-plus/test";
import { asText, outputText } from "./history.ts";

const user = (text: string) => ({ role: "user", content: [{ type: "text", text }] });

it("gives a new session the whole thread, and marks what is only history", () => {
  expect(asText([user("Hello"), user("Go on")])).toBe("Hello\n\nGo on");
  const input = { query: "costs" };
  const call = { toolCallId: "1", toolName: "search_pages" };
  const text = asText([
    user("Hello"),
    {
      role: "assistant",
      content: [
        { type: "reasoning", text: "Hidden" },
        { type: "text", text: "I look." },
        { type: "tool-call", ...call, input },
      ],
    },
    {
      role: "tool",
      content: [{ type: "tool-result", ...call, output: { type: "json", value: ["One"] } }],
    },
    user("And now?"),
  ]);
  expect(text).toContain("## Message\n\nHello\n\n## You\n\nI look.");
  expect(text).toContain('[You called search_pages with {"query":"costs"}]');
  expect(text).toContain('[search_pages answered:]\n["One"]\n</history>\n\nAnd now?');
  expect(text).not.toContain("Hidden");
});

it("reads every form of a result", () => {
  expect(outputText({ type: "text", value: "One" })).toBe("One");
  expect(outputText({ type: "json", value: { a: 1 } })).toBe('{"a":1}');
  const value = ["One", "Two"].map((text) => ({ type: "text", text }));
  expect(outputText({ type: "content", value })).toBe("One\nTwo");
});
