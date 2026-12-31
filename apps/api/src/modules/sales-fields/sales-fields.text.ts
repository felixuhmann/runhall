import { fieldTypeName, formatNumber } from "@company/shared";
import type { Change, FieldValue, FieldValues, SalesField } from "@company/shared";
import type { z } from "zod";
import type { NamedValue } from "./by-name.rules.ts";
import { savedSettings } from "./sales-fields.schemas.ts";
import type { ownFields, ownValues, GivenFilter } from "./sales-fields.schemas.ts";

export function settingsChange(tool: string, output: unknown): Change | null {
  if (tool !== "change_sales_settings") {
    return null;
  }
  const saved = savedSettings.safeParse(output).data;
  return {
    kind: "salesSettings",
    text: saved?.text ?? String(output),
    isDone: saved !== undefined,
  };
}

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

/** What a new field takes, for a card. */
export const typeInWords = ({ type, choices }: Pick<SalesField, "type" | "choices">): string =>
  [fieldTypeName[type], ...choices.map(({ name }) => name)].join(" · ");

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
