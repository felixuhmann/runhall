import type { FieldUse, FieldValues, SalesField } from "@company/shared";
import { fieldType, fieldValue } from "@company/shared";
import { z } from "zod";

/** As the database gives it. */
export type FieldRow = SalesField;
export type ChoiceRow = FieldRow["choices"][number];
export type FieldKind = FieldRow["kind"];
export type StoredValue = FieldValues[string];
export type UseRow = FieldUse;

export const savedSettings = z.object({ text: z.string() });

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
export type GivenFilter = z.infer<typeof givenFilters>[number];
