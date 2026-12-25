import { getSchema } from "@tiptap/core";
import { Fragment, Slice } from "@tiptap/pm/model";
import { hasRows, oneLine, rowsOf } from "./paste.ts";
import { schemaExtensions } from "./schema.ts";
import { describe, expect, it } from "vite-plus/test";
import { allCommands, fitOf } from "./commands.ts";

describe("pasted rows", () => {
  it.each([
    [
      "cells of a spreadsheet",
      "A\tB\n1\t2\n",
      [
        ["A", "B"],
        ["1", "2"],
      ],
    ],
    [
      "a spreadsheet file",
      'Name,Note,Days\r\n,"a, ""b""",3',
      [
        ["Name", "Note", "Days"],
        ["", 'a, "b"', "3"],
      ],
    ],
    [
      "short rows of a file",
      "a,b\nc,d\ne,f",
      [
        ["a", "b"],
        ["c", "d"],
        ["e", "f"],
      ],
    ],
  ])("become a table from %s", (_, text, rows) => {
    expect(rowsOf(text)).toEqual(rows);
  });

  it.each([
    ["one line", "a\tb"],
    ["two sentences", "Yes, please\nNo, thanks"],
    ["uneven rows", "a\tb\nc"],
    ["words", "one\ntwo"],
  ])("stay text when they are %s", (_, text) => {
    expect(rowsOf(text)).toBeNull();
  });
});

const best = (typed: string) =>
  allCommands.toSorted((one, other) => fitOf(typed, other) - fitOf(typed, one))[0]?.label;

it("finds a command by its name before its keywords", () => {
  expect(best("outl")).toBe("Outline");
  expect(best("todo")).toBe("Task list");
});

describe("what is pasted into a cell", () => {
  const schema = getSchema(schemaExtensions);
  const cell = (words: string) =>
    schema.node("tableCell", null, schema.node("paragraph", null, schema.text(words)));

  it("is one line, unless it has rows", () => {
    const lines = new Slice(Fragment.from([cell("a"), cell("b")]), 0, 0);
    expect(hasRows(lines)).toBe(false);
    expect(oneLine(lines, schema).textBetween(0, 3)).toBe("a b");
    const rows = schema.node("tableRow", null, [cell("a"), cell("b")]);
    expect(hasRows(new Slice(Fragment.from(rows), 0, 0))).toBe(true);
  });
});
