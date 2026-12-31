import type { ModelMessage } from "ai";
import { describe, expect, it } from "vite-plus/test";
import type { RunEvent, Saved } from "../runs/history.rules.ts";
import { isLeftOut, newestShown, withoutNote } from "./notes.rules.ts";

const JAY = "00000000-0000-4000-8000-000000000001";

const row = (position: number, event: RunEvent): Saved => ({ position, event });

/** A step that thinks, writes and calls a tool. */
const step = (toolName: string, note: number | null = null): RunEvent => {
  const messages: Array<ModelMessage> = [
    {
      role: "assistant",
      content: [
        { type: "reasoning", text: "Hidden", providerOptions: { endpoint: { id: "r" } } },
        { type: "text", text: "Seen" },
        { type: "tool-call", toolCallId: "call", toolName, input: { edits: "Quokka" } },
      ],
    },
  ];
  return {
    kind: "step",
    content: {
      messages,
      connectionId: JAY,
      model: "scripted",
      instructions: 1,
      note,
      seen: 1,
      tokens: { input: 20, output: 5 },
      cost: 0,
      milliseconds: 1,
      claim: 1,
    },
  };
};
const result = (stepAt: number, revision: number, tool = "remember"): RunEvent => ({
  kind: "result",
  content: {
    step: stepAt,
    toolCallId: "call",
    tool,
    output: { isSaved: true, revision, text: "Saved. Quokka" },
    waitsFor: null,
  },
});

/** The positions at which these words are left. */
const at = (rows: Array<Saved>, words: string) =>
  rows.flatMap(({ position, event }) => (JSON.stringify(event).includes(words) ? [position] : []));

const without = (rows: Array<Saved>) =>
  rows.map(({ position, event }) => row(position, withoutNote(event)));

describe("an event without what it says about a note", () => {
  const rows = [
    row(1, step("remember")),
    row(2, result(1, 5)),
    row(3, step("search_pages", 5)),
    row(4, step("search_pages")),
    row(5, step("edit_page")),
    row(6, result(5, 5, "edit_page")),
  ];

  it("has no words of a call, no thought that knew the note and everything else", () => {
    const seen = without(rows);
    expect(at(seen, "Quokka")).toEqual([3, 4, 5, 6]);
    expect(at(seen, "leftOut")).toEqual([1]);
    expect(at(seen, "Hidden")).toEqual([4, 5]);
    expect(at(seen, "Seen")).toEqual([1, 3, 4, 5]);
    expect(at(seen, "toolCallId")).toEqual([1, 2, 3, 4, 5, 6]);
    expect(at(seen, '"isSaved":true')).toEqual([2, 6]);
    expect(newestShown(seen, null)).toBeNull();
    expect(seen.slice(3)).toEqual(rows.slice(3));
    expect(without(seen)).toEqual(seen);
  });

  it("does not quote a wrong input that the SDK answered", () => {
    const wrong = step("remember");
    if (wrong.kind === "step") {
      wrong.content.messages.push({
        role: "tool",
        content: [
          {
            type: "tool-result",
            toolCallId: "call",
            toolName: "remember",
            output: { type: "error-text", value: "Invalid input: Quokka" },
          },
        ],
      });
    }
    expect(at(without([row(1, wrong)]), "Quokka")).toEqual([]);
  });
});

it("knows the newest version of the note that a request shows", () => {
  expect(newestShown([row(1, result(1, 0))], null)).toBeNull();
  expect(newestShown([], 4)).toBe(4);
  expect(newestShown([row(1, result(1, 7)), row(2, result(1, 6))], 4)).toBe(7);
});

it("tells a call that was left out from one with a wrong input", () => {
  expect(isLeftOut("remember", { leftOut: true })).toBe(true);
  expect(isLeftOut("remember", {})).toBe(false);
  expect(isLeftOut("edit_page", { leftOut: true })).toBe(false);
});
