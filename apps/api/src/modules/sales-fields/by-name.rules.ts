import { valueIn } from "@company/shared";
import type { FieldFilter, FieldType, FieldValue, SalesField, SalesKind } from "@company/shared";
import type { z } from "zod";
import { noneCalled } from "../tools/wording.text.ts";
import type { givenValues, GivenFilter } from "./sales-fields.schemas.ts";

export const MANY: Record<SalesKind, string> = {
  company: "companies",
  contact: "contacts",
  deal: "deals",
};
const isCalled = (name: string) => {
  const wanted = name.trim().toLowerCase();
  return (it: { name: string }) => it.name.toLowerCase() === wanted;
};
/** The field with this name among those of one kind, or why it is not there. */
export function fieldCalled(
  fields: Array<SalesField>,
  kind: SalesKind,
  name: string,
): SalesField | string {
  const same = fields.filter((field) => field.kind === kind);
  return (
    same.find(isCalled(name)) ??
    noneCalled(
      name,
      ["field", `fields of ${MANY[kind]}`],
      same.map((field) => field.name),
    )
  );
}
export const choiceCalled = ({ name: of, choices }: SalesField, name: string) =>
  choices.find(isCalled(name)) ??
  noneCalled(
    name,
    ["choice", `choices of ${of}`],
    choices.map((choice) => choice.name),
  );

const TAKES: Record<Exclude<FieldType, "choice">, string> = {
  text: "a text of one line and at most 200 characters",
  number: "a number, such as 40 or 7.5",
  date: "a day, such as 2027-01-29",
};
/** What a field takes for this, or why it takes something else. Null is no value. */
function valueCalled(
  field: SalesField,
  given: FieldValue | null,
): { value: FieldValue | null; why?: never } | { why: string } {
  if (given === null) {
    return { value: null };
  }
  const { name, type } = field;
  if (type === "choice") {
    const choice = choiceCalled(field, String(given));
    return typeof choice === "string" ? { why: choice } : { value: choice.id };
  }
  const { data } = valueIn(field).safeParse(given);
  return data === undefined
    ? { why: `${name} takes ${TAKES[type]}. “${given}” is not one.` }
    : { value: data };
}

export interface NamedValue {
  field: SalesField;
  value: FieldValue | null;
}
/** The fields with these names and what they get, or why one cannot get it. */
export function valuesCalled(
  fields: Array<SalesField>,
  kind: SalesKind,
  given: z.infer<typeof givenValues>,
): Array<NamedValue> | string {
  const named: Array<NamedValue> = [];
  for (const { name, value } of given) {
    const field = fieldCalled(fields, kind, name);
    if (typeof field === "string") {
      return field;
    }
    if (named.some((it) => it.field.id === field.id)) {
      return `Give ${field.name} once.`;
    }
    const taken = valueCalled(field, value);
    if (taken.why !== undefined) {
      return taken.why;
    }
    named.push({ field, value: taken.value });
  }
  return named;
}

const WAYS: Record<FieldType, string> = {
  text: "words",
  number: "from and to",
  date: "from and to",
  choice: "choices",
};
const waysIn = ({ choices, words, from, to }: GivenFilter) => [
  ...(choices ? [WAYS.choice] : []),
  ...(words === undefined ? [] : [WAYS.text]),
  ...(from === undefined && to === undefined ? [] : [WAYS.number]),
];

/** The same filter by IDs, or why it does not fit the type of the field. */
function filterCalled(field: SalesField, given: GivenFilter): FieldFilter | string {
  const { id: fieldId, name, type } = field;
  const { choices, words, from, to, none = false } = given;
  const ways = waysIn(given);
  const hasOwn = ways.length === 1 && ways[0] === WAYS[type];
  if (!hasOwn && !(none && ways.length === 0)) {
    return `${name} is a ${type}. Filter it with ${WAYS[type]}, or with none for those without a value.`;
  }
  if (!hasOwn) {
    return { by: "none", fieldId };
  }
  if (none && type !== "choice") {
    return `Filter ${name} with ${WAYS[type]} or with none, not with both.`;
  }
  if (type === "text") {
    return { by: "words", fieldId, words: words ?? "" };
  }
  const ends: Array<FieldValue | null> = [];
  for (const value of type === "choice" ? (choices ?? []) : [from, to]) {
    const taken = valueCalled(field, value ?? null);
    if (taken.why !== undefined) {
      return taken.why;
    }
    ends.push(taken.value);
  }
  return type === "choice"
    ? { by: "choice", fieldId, choices: [...(none ? ["none"] : []), ...ends.map(String)] }
    : { by: "range", fieldId, from: ends[0] ?? null, to: ends[1] ?? null };
}
export function filtersCalled(
  fields: Array<SalesField>,
  kind: SalesKind,
  given: Array<GivenFilter>,
): Array<FieldFilter> | string {
  const filters: Array<FieldFilter> = [];
  for (const one of given) {
    const field = fieldCalled(fields, kind, one.name);
    const filter = typeof field === "string" ? field : filterCalled(field, one);
    if (typeof filter === "string") {
      return filter;
    }
    filters.push(filter);
  }
  return filters;
}

/** The field and the choice that a call names by name. */
export const namedIds = ({ field, value }: NamedValue): Array<string> => [
  field.id,
  ...(field.type === "choice" && value !== null ? [String(value)] : []),
];
