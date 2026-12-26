import type { ModelMessage } from "ai";
import { describe, expect, it } from "vite-plus/test";
import { isLeftOut, newestShown, withoutNotes } from "./remember.ts";
import type { NoteReader } from "./remember.ts";
import type { RunEvent, Saved } from "./run.ts";

const JAY = "00000000-0000-4000-8000-000000000001";
const MIRA = "00000000-0000-4000-8000-000000000002";

type Row = Saved & { forId: string };
const row = (position: number, event: RunEvent, forId = JAY): Row => ({ position, event, forId });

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
  },
});

const reader = (id: string, ...revisions: Array<number>): NoteReader => ({
  id,
  revisions: new Set(revisions),
});
/** The positions at which these words are left. */
const at = (rows: Array<Row>, words: string) =>
  rows.flatMap(({ position, event }) => (JSON.stringify(event).includes(words) ? [position] : []));

describe("what a call said about a note", () => {
  // Two steps of one conversation can give their calls the same ID.
  const rows = [
    row(1, step("remember")),
    row(2, result(1, 5)),
    row(3, step("remember", 5)),
    row(4, result(3, 9)),
    row(5, step("search_pages", 9)),
  ];

  it("is there for its person while the version it left exists", () => {
    expect(withoutNotes(rows, reader(JAY, 5, 9))).toEqual(rows);
  });

  it.each([
    ["another person", reader(MIRA)],
    ["everyone", null],
  ])("is left out for %s, and the call keeps its result", (_, who) => {
    const seen = withoutNotes(rows, who);
    expect(at(seen, "Quokka")).toEqual([5]);
    expect(at(seen, "leftOut")).toEqual([1, 3]);
    expect(at(seen, "toolCallId")).toEqual([1, 2, 3, 4, 5]);
    expect(at(seen, "Seen")).toEqual([1, 3, 5]);
    expect(newestShown(seen, null)).toBeNull();
  });

  it("goes once they cleared the note, with every thought that followed from it", () => {
    const seen = withoutNotes(
      [...rows, row(6, step("remember")), row(7, result(6, 12)), row(8, step("read_page", 12))],
      reader(JAY, 11, 12),
    );
    expect(at(seen, "Quokka")).toEqual([5, 6, 7, 8]);
    expect(at(seen, "Hidden")).toEqual([6, 8]);
  });

  it("stays when there was no note, also after they left and came back", () => {
    const refused = [row(1, step("remember")), row(2, result(1, 0))];
    expect(withoutNotes(refused, reader(JAY))).toEqual(refused);
  });

  it("leaves other tools alone", () => {
    const others = [row(1, step("edit_page")), row(2, result(1, 5, "edit_page"))];
    expect(withoutNotes(others, null)).toEqual(others);
  });

  it("includes what the SDK answers to a wrong input", () => {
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
    expect(at(withoutNotes([row(1, wrong)], reader(MIRA)), "Quokka")).toEqual([]);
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
