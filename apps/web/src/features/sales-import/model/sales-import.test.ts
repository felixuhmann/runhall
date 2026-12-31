import type { ImportPreview } from "@company/shared";
import { expect, it } from "vite-plus/test";
import { countsOf, goalsOf, importAction, newFieldsInWords } from "./sales-import.ts";

const preview: ImportPreview = {
  file: "Clients and leads.csv",
  rowCount: 212,
  newCount: 181,
  knownCount: 23,
  leftOutCount: 8,
  companyCount: 41,
  filledCount: 5,
  repeatedCount: 0,
  usedCompanyCount: 48,
  columns: [],
  leftOut: [{ reason: "no_name", count: 8, rows: [3, 9] }],
  together: [],
  stages: [],
  ignored: [],
};

it("says how many are new, known and left out, and why", () => {
  expect(countsOf(preview, "contact", preview)).toEqual([
    { count: 181, label: "New contacts", note: "at 48 companies, 41 of them new" },
    {
      count: 23,
      label: "Already here",
      note: "Same email address. Only empty fields are filled.",
    },
    { count: 8, label: "Left out", note: "No name and no email address" },
  ]);
});

it("says on the button what it does, and nothing when it would do nothing", () => {
  expect(importAction({ newCount: 1, filledCount: 5 }, "company")).toBe("Import 1 company");
  expect(importAction({ newCount: 0, filledCount: 1200 }, "deal")).toBe("Fill in 1,200 deals");
  expect(importAction({ newCount: 0, filledCount: 0 }, "deal")).toBeNull();
});

it("offers a new field only to those who can make one", () => {
  const column = { name: "Status", example: "warm", readAs: null, to: null };
  const goals = (role: "admin" | "member") =>
    goalsOf({ ...column, newFields: ["text", "choice"] }, "contact", [], role).newFields;
  expect(goals("admin")).toEqual([
    { value: "new:text", label: "New field: Status (text)" },
    { value: "new:choice", label: "New field: Status (choice)" },
  ]);
  expect(goals("member")).toEqual([]);
});

const field = (name: string, stays: boolean) => ({ id: name, name, stays });
it("says which new fields go when it is undone, and which stay", () => {
  expect(newFieldsInWords({ fields: [], isUndone: false })).toEqual([]);
  const fields = [field("Size", false), field("Status", false), field("Region", true)];
  expect(newFieldsInWords({ fields, isUndone: false })).toEqual([
    "Undoing deletes the new fields “Size” and “Status”.",
    "The new field “Region” stays, because somebody changed it or something still has a value there.",
  ]);
  expect(newFieldsInWords({ fields: [field("Region", true)], isUndone: true })).toEqual([
    "The new field “Region” stayed, because somebody changed it or something still has a value there.",
  ]);
});
