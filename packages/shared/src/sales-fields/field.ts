import { z } from "zod";
import { activityLine, salesKind } from "../names.ts";
import { id, day, oneLine } from "../primitives.ts";

export const fieldType = z.enum(["text", "number", "date", "choice"]);
export type FieldType = z.infer<typeof fieldType>;
export const fieldTypeName: Record<FieldType, string> = {
  text: "Text",
  number: "Number",
  date: "Date",
  choice: "Choice",
};

const name = oneLine("Enter a name.").max(40, "Use 40 characters or fewer.");
const fieldChoice = z.object({ id, name: z.string() });
export type FieldChoice = z.infer<typeof fieldChoice>;
/** What a team wants to know about each company, contact or deal besides the usual. */
export const salesField = z.object({
  id,
  kind: salesKind,
  name: z.string(),
  /** It stays. */
  type: fieldType,
  /** From the first to the last. Only a choice has any. */
  choices: z.array(fieldChoice),
});
export type SalesField = z.infer<typeof salesField>;

/** How many have a value of a field. One with choices has a row for each choice that somebody uses. */
export const fieldUse = z.object({
  choiceId: id.nullable(),
  /** Without those in Trash. */
  count: z.number(),
  inTrash: z.number(),
});
export type FieldUse = z.infer<typeof fieldUse>;
/** Of the whole field, or only of this choice. */
export const usesOf = (uses: Array<FieldUse>, choice: FieldChoice | null) => {
  const counted = choice ? uses.filter(({ choiceId }) => choiceId === choice.id) : uses;
  return {
    count: counted.reduce((sum, { count }) => sum + count, 0),
    inTrash: counted.reduce((sum, { inTrash }) => sum + inTrash, 0),
  };
};

/** A text, a number, a day or the ID of a choice. */
export const fieldValue = z.union([z.string(), z.number()]);
export type FieldValue = z.infer<typeof fieldValue>;
/** By the ID of the field. One without a value is not there. */
export const fieldValues = z.record(id, fieldValue);
export type FieldValues = z.infer<typeof fieldValues>;

const LARGEST = 1_000_000_000_000;
const text = oneLine("Enter a text.");
const number = z
  .number("Enter a number.")
  .min(-LARGEST, "Use a smaller number.")
  .max(LARGEST, "Use a smaller number.");
/** What a field takes. */
export function valueIn({ type, choices }: SalesField): z.ZodType<FieldValue> {
  switch (type) {
    case "text":
      return text;
    case "number":
      return number;
    case "date":
      return day;
    case "choice":
      return z.string().refine((value) => choices.some((choice) => choice.id === value));
  }
}

/** `from` is the value the person saw. Null is none. */
export const changeFieldInput = z.object({
  property: z.literal("field"),
  fieldId: id,
  from: fieldValue.nullable(),
  to: fieldValue.nullable(),
});
export type ChangeFieldInput = z.infer<typeof changeFieldInput>;

/** With the names that the field and a choice had then, because both can be deleted. */
export const fieldChange = z.object({
  field: salesField.pick({ id: true, name: true, type: true }),
  from: fieldValue.nullable(),
  to: fieldValue.nullable(),
});
export type FieldChange = z.infer<typeof fieldChange>;
export const fieldActivity = activityLine.extend({
  kind: z.literal("field"),
  ...fieldChange.shape,
});

/** `from` is what the person saw. */
export const changeFieldSettings = [
  /** The client picks the IDs. The field comes last. */
  z.object({
    change: z.literal("addField"),
    id,
    kind: salesKind,
    name,
    type: fieldType,
    choices: z.array(z.object({ id, name })),
  }),
  z.object({ change: z.literal("renameField"), id, from: z.string(), to: name }),
  /** All of this kind, from the first to the last. */
  z.object({
    change: z.literal("orderFields"),
    kind: salesKind,
    from: z.array(id),
    to: z.array(id),
  }),
  /** Every value goes with it. */
  z.object({ change: z.literal("deleteField"), id }),
  z.object({ change: z.literal("addChoice"), fieldId: id, id, name }),
  z.object({ change: z.literal("renameChoice"), fieldId: id, id, from: z.string(), to: name }),
  z.object({
    change: z.literal("orderChoices"),
    fieldId: id,
    from: z.array(id),
    to: z.array(id),
  }),
  /** Whatever has it has no value afterwards. */
  z.object({ change: z.literal("deleteChoice"), fieldId: id, id }),
] as const;
export type ChangeFieldSettings = z.infer<(typeof changeFieldSettings)[number]>;

export const formatNumber = (value: number): string =>
  new Intl.NumberFormat("en", { maximumFractionDigits: 20 }).format(value);
