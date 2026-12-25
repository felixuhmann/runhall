import { getSchema } from "@tiptap/core";
import { AllSelection, EditorState, TextSelection } from "@tiptap/pm/state";
import { describe, expect, it } from "vite-plus/test";
import { readMarkdown, writeMarkdown } from "./markdown.ts";
import { continuing } from "./completion.ts";
import { diffLines, passageIn, replacePassage } from "./passage.ts";
import { schemaExtensions } from "./schema.ts";

const schema = getSchema(schemaExtensions);

/** Selects from the first word to the end of the last one. */
function select(page: string, first: string, last: string) {
  const source = readMarkdown(schema, page)!;
  const at = (words: string) => {
    let found = 0;
    source.doc.descendants((node, pos) => {
      const index = node.isText ? (node.text ?? "").indexOf(words) : -1;
      found ||= index === -1 ? 0 : pos + index;
    });
    return found;
  };
  const selection = TextSelection.create(source.doc, at(first), at(last) + last.length);
  return { source, state: EditorState.create({ doc: source.doc, selection }) };
}

function rewrite(page: string, [first, last]: [string, string], change: (text: string) => string) {
  const { source, state } = select(page, first, last);
  const passage = passageIn(state)!;
  const tr = replacePassage(state, passage, change(passage.text))!;
  tr.doc.check();
  return { sent: passage.text, page: writeMarkdown(source, tr.doc) };
}

describe("a passage", () => {
  it.each([
    ["words of a line", "One two three.", ["two", "two"], "two", "2", "One 2 three."],
    ["words with spaces around", "One two three.", [" two", "two "], "two", "2", "One 2 three."],
    [
      "words with formatting and a link",
      "See **the [plan](https://a.example)** now.",
      ["the", "plan"],
      "**the [plan](https://a.example)**",
      "**our [plan](https://a.example)**",
      "See **our [plan](https://a.example)** now.",
    ],
    ["a heading", "## Old name\n\nText", ["Old", "name"], "Old name", "New", "## New\n\nText"],
    [
      "parts of two paragraphs",
      "One two.\n\nThree four.\n\nFive.",
      ["two", "Three"],
      "two.\n\nThree",
      "2\n\n3",
      "One 2\n\n3 four.\n\nFive.",
    ],
    [
      "items of a list",
      "Intro\n\n- one\n- two\n- three\n\nEnd",
      ["one", "two"],
      "- one\n- two",
      "- 1\n- 1.5\n- 2",
      "Intro\n\n- 1\n- 1.5\n- 2\n- three\n\nEnd",
    ],
    [
      "a list with a heading above it",
      "# Plan\n\n- one\n- two\n\nEnd",
      ["Plan", "two"],
      "# Plan\n\n- one\n- two",
      "# Our plan\n\n- 1\n- 2",
      "# Our plan\n\n- 1\n- 2\n\nEnd",
    ],
    [
      "a paragraph that becomes a list",
      "One, two.\n\nEnd",
      ["One", "two."],
      "One, two.",
      "- One\n- Two",
      "- One\n- Two\n\nEnd",
    ],
    [
      "a list that becomes a paragraph",
      "- one\n- two\n\nEnd",
      ["one", "two"],
      "- one\n- two",
      "One and two.",
      "One and two.\n\nEnd",
    ],
    ["a cell", "| A |\n| - |\n| one |", ["one", "one"], "one", "1\n\n2", "| A |\n| - |\n| 1 2 |"],
  ] as const)("replaces %s", (_, page, [first, last], sent, answer, after) => {
    expect(rewrite(page, [first, last], () => answer)).toEqual({ sent, page: after });
  });

  it("changes nothing when it comes back the same", () => {
    const page = "# Plan\n\nWhy *we* wait:\n\n1. one\n   - deep\n2. two\n\n> [!NOTE]\n> Careful.";
    expect(rewrite(page, ["Plan", "Careful."], (text) => text)).toEqual({ sent: page, page });
  });

  it("can be the whole page", () => {
    const { doc } = readMarkdown(schema, "# Plan\n\nOne \n\n| A |\n| - |\n| b |")!;
    const state = EditorState.create({ doc, selection: new AllSelection(doc) });
    const passage = passageIn(state)!;
    expect(passage.text).toBe("# Plan\n\nOne\n\n| A |\n| - |\n| b |");
    const { doc: changed } = replacePassage(state, passage, "- New")!;
    changed.check();
    expect(changed.textContent).toBe("New");
  });

  it.each([
    ["code", "```\nlet a\n```", "let", "a"],
    ["cells", "| A | B |\n| - | - |\n| one | two |", "one", "two"],
    ["words and a cell", "Text\n\n| A |\n| - |\n| one |", "Text", "one"],
  ])("cannot be %s", (_, page, first, last) => {
    expect(passageIn(select(page, first, last).state)).toBeNull();
  });
});

describe("the lines that changed", () => {
  it("keeps the ones both texts have", () => {
    expect(diffLines("a\nb\nc\nd", "a\nx\nc\nd\ne")).toEqual([
      { kind: "same", text: "a" },
      { kind: "removed", text: "b" },
      { kind: "added", text: "x" },
      { kind: "same", text: "c" },
      { kind: "same", text: "d" },
      { kind: "added", text: "e" },
    ]);
  });
});

describe("a suggestion", () => {
  it.each([
    ["The launch moved", " because it was late.\n", " because it was late."],
    ["The launch mov", "ed.", "ed."],
    ["The launch ", " moved.", "moved."],
    ["The launch.\n", "\nIt moved\nagain.", "It moved again."],
    ["The launch", " \n", ""],
  ])("continues %j", (before, text, shown) => {
    expect(continuing(before, text)).toBe(shown);
  });
});
