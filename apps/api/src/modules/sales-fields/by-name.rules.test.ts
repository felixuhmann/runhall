import type { SalesField } from "@company/shared";
import { expect, it } from "vite-plus/test";
import { filtersCalled, valuesCalled } from "./by-name.rules.ts";
import { givenFilters } from "./sales-fields.schemas.ts";
import { describeFields, describeValues, filtersInWords } from "./sales-fields.text.ts";

const fields: Array<SalesField> = [
  { id: "hours", kind: "deal", name: "Hours", type: "number", choices: [] },
  { id: "starts", kind: "deal", name: "Starts", type: "date", choices: [] },
  { id: "note", kind: "deal", name: "Note", type: "text", choices: [] },
  {
    id: "work",
    kind: "deal",
    name: "Type of work",
    type: "choice",
    choices: [
      { id: "website", name: "Website" },
      { id: "app", name: "App" },
    ],
  },
  { id: "size", kind: "company", name: "Hours", type: "text", choices: [] },
];
const deals = fields.slice(0, 4);

it("shows a model the names, not the IDs, and only what has a value", () => {
  expect(describeFields(deals).at(-1)).toEqual({
    name: "Type of work",
    type: "choice",
    choices: ["Website", "App"],
  });
  expect(describeFields(deals)[0]).toEqual({ name: "Hours", type: "number" });
  expect(describeValues({ hours: 0, work: "app", gone: "x" }, deals)).toEqual({
    Hours: 0,
    "Type of work": "App",
  });
});

it("takes a value for the field of the right kind, and null for none", () => {
  expect(valuesCalled(fields, "deal", [{ name: " hours ", value: 40 }])).toEqual([
    { field: fields[0], value: 40 },
  ]);
  expect(valuesCalled(fields, "company", [{ name: "Hours", value: "Long" }])).toEqual([
    { field: fields[4], value: "Long" },
  ]);
  expect(valuesCalled(fields, "deal", [{ name: "Type of work", value: null }])).toEqual([
    { field: fields[3], value: null },
  ]);
  const twice = [
    { name: "Hours", value: 1 },
    { name: "hours", value: 2 },
  ];
  expect(valuesCalled(fields, "deal", twice)).toBe("Give Hours once.");
  expect(valuesCalled(fields, "contact", twice)).toBe(
    "There is no field called “Hours”. There are no fields of contacts.",
  );
});

it("filters each type in its own way", () => {
  expect(
    filtersCalled(fields, "deal", [
      { name: "Hours", from: 5 },
      { name: "Starts", from: "2027-01-01", to: "2027-01-31" },
      { name: "Note", words: "board" },
      { name: "Type of work", choices: ["app"], none: true },
      { name: "Note", none: true },
    ]),
  ).toEqual([
    { by: "range", fieldId: "hours", from: 5, to: null },
    { by: "range", fieldId: "starts", from: "2027-01-01", to: "2027-01-31" },
    { by: "words", fieldId: "note", words: "board" },
    { by: "choice", fieldId: "work", choices: ["none", "app"] },
    { by: "none", fieldId: "note" },
  ]);
  for (const [filter, why] of [
    [{ name: "Hours", from: "5" }, "Hours takes a number"],
    [{ name: "Hours", choices: ["5"] }, "Hours is a number. Filter it with from and to"],
    [{ name: "Starts" }, "Starts is a date. Filter it with from and to"],
    [{ name: "Type of work", words: "app" }, "Type of work is a choice. Filter it with choices"],
    [{ name: "Note", words: "board", none: true }, "not with both"],
  ] as const) {
    expect(filtersCalled(fields, "deal", givenFilters.parse([filter]))).toContain(why);
  }
});

it("says a filter as people read it", () => {
  expect(
    filtersInWords([
      { name: "Hours", from: 5, to: 1200 },
      { name: "Starts", to: "2027-01-31" },
      { name: "Note", words: "board" },
      { name: "Type of work", choices: ["App"], none: true },
    ]),
  ).toEqual([
    "Hours: 5 to 1,200",
    "Starts: up to 2027-01-31",
    "Note: “board”",
    "Type of work: App, none",
  ]);
});
