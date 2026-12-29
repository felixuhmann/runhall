import { expect, it } from "vite-plus/test";
import { companyHasWords } from "./customer-filter.ts";
import type { CompanySummary } from "./customer-contracts.ts";
import { valueIn } from "./sales-field-contracts.ts";
import type { FieldType, FieldValues, SalesField } from "./sales-field-contracts.ts";
import { byField, fieldsMatch } from "./sales-field-filter.ts";
import type { FieldFilter } from "./sales-field-filter.ts";

const field = (type: FieldType, choices: SalesField["choices"] = []): SalesField => ({
  id: type,
  kind: "deal",
  name: type,
  type,
  choices,
});
const work = field("choice", [
  { id: "website", name: "Website" },
  { id: "app", name: "App" },
]);
const small = { number: 9, date: "2027-01-31", choice: "website", text: "Mira found them" };
const large = { number: 10, date: "2027-02-01", choice: "app", text: "An old friend" };
const all: Record<string, FieldValues> = { none: {}, large, small };

const halden: CompanySummary = {
  id: "halden",
  name: "Halden",
  website: null,
  domain: null,
  about: null,
  relationship: "prospect",
  owner: null,
  labels: [],
  mainContact: null,
  contactCount: 0,
  dealCount: 0,
  lastContact: null,
  fields: small,
};
const matching = (filter: FieldFilter) =>
  Object.keys(all).filter((name) => fieldsMatch(all[name] ?? {}, [filter]));

it("keeps what has one of the choices, and what has none only when asked", () => {
  expect(matching({ by: "choice", fieldId: "choice", choices: ["app"] })).toEqual(["large"]);
  expect(matching({ by: "choice", fieldId: "choice", choices: ["none", "website"] })).toEqual([
    "none",
    "small",
  ]);
});

it("compares numbers and days with both ends, and leaves out what has none", () => {
  const range = { by: "range", from: null, to: null } as const;
  expect(matching({ ...range, fieldId: "number", from: 10 })).toEqual(["large"]);
  expect(matching({ ...range, fieldId: "number", to: 9 })).toEqual(["small"]);
  expect(matching({ ...range, fieldId: "number", from: 9, to: 10 })).toEqual(["large", "small"]);
  expect(matching({ ...range, fieldId: "date", from: "2027-02-01" })).toEqual(["large"]);
  expect(matching({ ...range, fieldId: "date", to: "2027-01-31" })).toEqual(["small"]);
});

it("finds words in a text, and what has no value", () => {
  expect(matching({ by: "words", fieldId: "text", words: "FOUND mira" })).toEqual(["small"]);
  expect(matching({ by: "none", fieldId: "text" })).toEqual(["none"]);
  expect(companyHasWords(halden, "halden website", [work])).toBe(true);
});

it("orders by the kind of value, with the choices as in Settings and nothing last", () => {
  const rows = Object.entries(all).map(([name, fields]) => ({ name, fields }));
  const order = (by: SalesField) => rows.toSorted(byField(by)).map(({ name }) => name);
  expect(order(field("number"))).toEqual(["small", "large", "none"]);
  expect(order(field("date"))).toEqual(["small", "large", "none"]);
  expect(order(work)).toEqual(["small", "large", "none"]);
  expect(order(field("text"))).toEqual(["large", "small", "none"]);
});

const takes = (by: SalesField, value: unknown) => valueIn(by).safeParse(value).success;
it("takes only what fits the type of a field", () => {
  expect(takes(field("number"), 7.5)).toBe(true);
  expect(takes(field("number"), "7")).toBe(false);
  expect(takes(field("number"), 1e13)).toBe(false);
  expect(takes(field("date"), "2027-01-31")).toBe(true);
  expect(takes(field("date"), "soon")).toBe(false);
  expect(takes(work, "app")).toBe(true);
  expect(takes(work, "App")).toBe(false);
  expect(takes(field("text"), " ")).toBe(false);
  expect(takes(field("text"), 7)).toBe(false);
});
