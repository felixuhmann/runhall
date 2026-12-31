import type { FieldFilter, SalesField } from "@company/shared";
import { describe, expect, it } from "vite-plus/test";
import { fieldsInTable, filterInWords, valueOf, withFilter } from "./fields.ts";

const field = (
  name: string,
  type: SalesField["type"],
  choices: Array<string> = [],
): SalesField => ({
  id: name,
  kind: "deal",
  name,
  type,
  choices: choices.map((choice) => ({ id: choice, name: choice })),
});
const hours = field("Hours", "number");
const starts = field("Starts", "date");
const decides = field("Decides", "text");
const work = field("Type of work", "choice", ["App", "Website"]);
const all = [work, hours, decides, starts];

describe("the fields of a table", () => {
  it("are the first three, so that it stays readable", () => {
    expect(fieldsInTable(all, null)).toEqual([work, hours, decides]);
  });

  it("begin with the one that orders it", () => {
    expect(fieldsInTable(all, starts)).toEqual([starts, work, hours]);
    expect(fieldsInTable(all, hours)).toEqual([hours, work, decides]);
  });
});

it("writes a value in the way of its type", () => {
  const values = { Hours: 1200.5, Starts: "2020-01-29", "Type of work": "App" };
  expect(all.map((each) => valueOf(each, values))).toEqual(["App", "1,200.5", null, "29 Jan 2020"]);
  expect(valueOf(work, { "Type of work": "deleted" })).toBeNull();
});

describe("a filter", () => {
  it.each<[FieldFilter, SalesField | undefined, string]>([
    [{ by: "range", fieldId: "Hours", from: 9, to: 1000 }, hours, "Hours: 9 to 1,000"],
    [{ by: "range", fieldId: "Hours", from: 0, to: null }, hours, "Hours: from 0"],
    [
      { by: "range", fieldId: "Starts", from: null, to: "2020-01-29" },
      starts,
      "Starts: up to 29 Jan 2020",
    ],
    [{ by: "words", fieldId: "Decides", words: "ren" }, decides, "Decides: “ren”"],
    [{ by: "none", fieldId: "Hours" }, hours, "Hours: None"],
    [
      { by: "choice", fieldId: "Type of work", choices: ["App", "none", "old"] },
      work,
      "Type of work: App, None, Deleted choice",
    ],
    [{ by: "none", fieldId: "old" }, undefined, "Deleted field"],
  ])("%# says what it is about", (filter, of, words) => {
    expect(filterInWords(filter, of)).toBe(words);
  });

  it("takes the place of the last one for the same field", () => {
    const first: FieldFilter = { by: "none", fieldId: "Hours" };
    const other: FieldFilter = { by: "words", fieldId: "Decides", words: "ren" };
    const next: FieldFilter = { by: "range", fieldId: "Hours", from: 9, to: null };
    expect(withFilter([first, other], "Hours", next)).toEqual([other, next]);
    expect(withFilter([first, other], "Hours", null)).toEqual([other]);
  });
});
