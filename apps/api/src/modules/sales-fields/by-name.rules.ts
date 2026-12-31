import { fieldType, fieldTypeName, fieldValue, formatNumber, valueIn } from "@company/shared";
import type {
  FieldFilter,
  FieldType,
  FieldValue,
  FieldValues,
  SalesField,
  SalesKind,
} from "@company/shared";
import { z } from "zod";
import { noneCalled } from "../issues/filter-by-name.rules.ts";

/** A field and what it takes, as a model reads it. */
const ownField = z.object({
  name: z.string(),
  type: fieldType,
  /** Only of a choice. */
  choices: z.array(z.string()).optional(),
});
export const ownFields = z.array(ownField);
/** By the name of the field, without those that have none. A choice is its name. */
export const ownValues = z.record(z.string(), fieldValue);
export const describeFields = (fields: Array<SalesField>): z.infer<typeof ownFields> =>
  fields.map(({ name, type, choices }) => ({
    name,
    type,
    ...(type === "choice" && { choices: choices.map((choice) => choice.name) }),
  }));
export const describeValues = (
  values: FieldValues,
  fields: Array<SalesField>,
): z.infer<typeof ownValues> =>
  Object.fromEntries(
    fields.flatMap(({ id: fieldId, name, choices }) => {
      const value = values[fieldId];
      return value === undefined
        ? []
        : [[name, choices.find(({ id }) => id === value)?.name ?? value] as const];
    }),
  );
export const fieldInWords = (value: FieldValue): string =>
  typeof value === "number" ? formatNumber(value) : value;

export const givenValues = z.array(z.object({ name: z.string(), value: fieldValue.nullable() }));
export const givenFilters = z.array(
  z.object({
    name: z.string(),
    choices: z.array(z.string()).optional(),
    words: z.string().optional(),
    from: fieldValue.optional(),
    to: fieldValue.optional(),
    none: z.boolean().optional(),
  }),
);
type GivenFilter = z.infer<typeof givenFilters>[number];

export const MANY: Record<SalesKind, string> = {
  company: "companies",
  contact: "contacts",
  deal: "deals",
};
/** What a new field takes, for a card. */
export const typeInWords = ({ type, choices }: Pick<SalesField, "type" | "choices">): string =>
  [fieldTypeName[type], ...choices.map(({ name }) => name)].join(" · ");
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
/** The same filter by IDs, or why it does not fit the type of the field. */
function filterCalled(field: SalesField, given: GivenFilter): FieldFilter | string {
  const { id: fieldId, name, type } = field;
  const { choices, words, from, to, none = false } = given;
  const ways = [
    ...(choices ? [WAYS.choice] : []),
    ...(words === undefined ? [] : [WAYS.text]),
    ...(from === undefined && to === undefined ? [] : [WAYS.number]),
  ];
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
/** As a chat says it. */
export const filtersInWords = (given: Array<GivenFilter>): Array<string> =>
  given.map(({ name, choices = [], words, from, to, none }) => {
    const [first, last] = [from, to].map((end) => (end === undefined ? null : fieldInWords(end)));
    const parts = [
      ...choices,
      ...(words === undefined ? [] : [`“${words}”`]),
      ...(first && last ? [`${first} to ${last}`] : []),
      ...(first && !last ? [`from ${first}`] : []),
      ...(!first && last ? [`up to ${last}`] : []),
      ...(none ? ["none"] : []),
    ];
    return `${name}: ${parts.join(", ")}`;
  });

/** The field and the choice that a call names by name. */
export const namedIds = ({ field, value }: NamedValue): Array<string> => [
  field.id,
  ...(field.type === "choice" && value !== null ? [String(value)] : []),
];

/** What a card says of a new value. */
export const valueInWords = ({ field, value }: NamedValue): string | null =>
  value === null
    ? null
    : (field.choices.find(({ id }) => id === value)?.name ?? fieldInWords(value));
/** Such as “Type of work: App”. */
export const valuesLine = (values: z.infer<typeof ownValues>): Array<string> =>
  Object.entries(values).map(([name, value]) => `${name}: ${fieldInWords(value)}`);

/** For the descriptions of tools, which every step sends. So they are short, and a refusal explains the rest. */
export const OWN_FIELDS = "ownFields are fields that this team made, and fields has their values.";
export const FIND_FIELDS =
  "The filter fields takes them by name, with choices, words, from and to for a number or a day, or none for no value. orderField orders by one.";
export const SET_FIELDS = "fields sets own fields by name, and null clears one.";
