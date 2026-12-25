import { describe, expect, it } from "vite-plus/test";
import { allCommands, fitOf } from "./commands.ts";
import { rowsOf } from "./paste.ts";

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
