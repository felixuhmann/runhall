import { getSchema } from "@tiptap/core";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import { expect, it } from "vite-plus/test";
import { withMovedBlock } from "./blocks.ts";
import { readMarkdown } from "./read-markdown.ts";
import { schemaExtensions } from "./schema.ts";
import { toMarkdown } from "./write-markdown.ts";

const schema = getSchema(schemaExtensions);

/** The page after the block with these words has moved, and the words at the caret then. */
function move(page: string, words: string, step: 1 | -1) {
  const { doc } = readMarkdown(schema, page)!;
  let caret = 0;
  doc.descendants((node, pos) => {
    caret ||= node.text === words ? pos + 1 : 0;
  });
  const state = EditorState.create({ doc, selection: TextSelection.create(doc, caret) });
  const moved = withMovedBlock(state, step);
  return moved && { page: toMarkdown(moved.doc), at: moved.selection.$from.parent.textContent };
}

it("moves a block past the one beside it and keeps the caret in it", () => {
  expect(move("One\n\n## Two\n\nThree", "Two", -1)).toEqual({
    page: "## Two\n\nOne\n\nThree",
    at: "Two",
  });
  expect(move("One\n\n## Two\n\nThree", "Two", 1)).toEqual({
    page: "One\n\nThree\n\n## Two",
    at: "Two",
  });
});

it("moves an item within its list only", () => {
  expect(move("Text\n\n- One\n- Two", "Two", -1)).toEqual({
    page: "Text\n\n- Two\n- One",
    at: "Two",
  });
  expect(move("Text\n\n- One\n- Two", "One", -1)).toBeNull();
});

it("does not move the first block up", () => {
  expect(move("One\n\nTwo", "One", -1)).toBeNull();
});
