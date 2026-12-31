import { rowsOf } from "./paste.ts";
import { describe, expect, it } from "vite-plus/test";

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
