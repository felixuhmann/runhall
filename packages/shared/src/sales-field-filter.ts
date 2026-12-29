import { z } from "zod";
import { uuid as id } from "./contracts.ts";
import { fieldValue } from "./sales-field-contracts.ts";
import type { FieldValues, SalesField } from "./sales-field-contracts.ts";
import { hasWords } from "./text.ts";

const NONE = "none";
/** What the value of a field has to be. */
export const fieldFilter = z.discriminatedUnion("by", [
  /** One of these choices, or none. */
  z.object({
    by: z.literal("choice"),
    fieldId: id,
    choices: z.array(z.union([z.literal(NONE), id])),
  }),
  /** A number or a day from the one to the other, both included. */
  z.object({
    by: z.literal("range"),
    fieldId: id,
    from: fieldValue.nullable(),
    to: fieldValue.nullable(),
  }),
  z.object({ by: z.literal("words"), fieldId: id, words: z.string() }),
  z.object({ by: z.literal("none"), fieldId: id }),
]);
export type FieldFilter = z.infer<typeof fieldFilter>;

const matches = (values: FieldValues, filter: FieldFilter) => {
  const value = values[filter.fieldId];
  switch (filter.by) {
    case "choice":
      return filter.choices.includes(typeof value === "string" ? value : NONE);
    case "range":
      return (
        value !== undefined &&
        (filter.from === null || value >= filter.from) &&
        (filter.to === null || value <= filter.to)
      );
    case "words":
      return typeof value === "string" && hasWords([value], filter.words);
    case "none":
      return value === undefined;
  }
};
export const fieldsMatch = (values: FieldValues, filters: Array<FieldFilter>) =>
  filters.every((filter) => matches(values, filter));

/** What the values say in words. */
export const fieldTexts = (values: FieldValues, fields: Array<SalesField>): Array<string> =>
  fields.flatMap(({ id: fieldId, type, choices }) => {
    const value = values[fieldId];
    return typeof value !== "string" || type === "date"
      ? []
      : type === "text"
        ? value
        : (choices.find((choice) => choice.id === value)?.name ?? []);
  });

const alphabet = new Intl.Collator("en");
/**
 * From the smallest number, the first day, the first choice as in Settings, or by the alphabet. What
 * has no value comes last.
 */
export const byField = ({ id: fieldId, type, choices }: SalesField) => {
  const place = new Map(choices.map((choice, index) => [choice.id, index]));
  return (one: { fields: FieldValues }, other: { fields: FieldValues }): number => {
    const [value, next] = [one.fields[fieldId], other.fields[fieldId]];
    if (value === undefined || next === undefined) {
      return Number(value === undefined) - Number(next === undefined);
    }
    if (typeof value === "number" || typeof next === "number") {
      return Number(value) - Number(next);
    }
    return type === "choice"
      ? (place.get(value) ?? 0) - (place.get(next) ?? 0)
      : alphabet.compare(value, next);
  };
};
