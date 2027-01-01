import { fieldFilter, formatNumber } from "@company/shared";
import type { FieldFilter, FieldType, FieldValue, FieldValues, SalesField } from "@company/shared";
import { parseAsJson } from "nuqs";
import { z } from "zod";
import { formatDay } from "@/lib/format/time";

/** In an address. A changed one opens all the same. */
export const fieldFilters = parseAsJson(z.array(fieldFilter)).withDefault([]);

export const NO_FIELD_VALUE = "None";
/** What the activity says of a value, where a choice is its name already. */
export function writeValue(type: FieldType, value: FieldValue): string {
  if (typeof value === "number") {
    return formatNumber(value);
  }
  return type === "date" ? formatDay(value, true) : value;
}
/** Null without a value, and for a choice that somebody just deleted. */
export function valueOf({ id, type, choices }: SalesField, values: FieldValues): string | null {
  const value = values[id];
  if (value === undefined) {
    return null;
  }
  return type === "choice"
    ? (choices.find((choice) => choice.id === value)?.name ?? null)
    : writeValue(type, value);
}

export const nameById = (fields: Array<SalesField>): Record<string, string> =>
  Object.fromEntries(fields.map(({ id, name }) => [id, name]));

const COLUMNS = 3;
/** The fields that a table shows: the one it is ordered by, then the first ones as in Settings. */
export const fieldsInTable = (
  fields: Array<SalesField>,
  order: SalesField | null,
): Array<SalesField> =>
  [...(order ? [order] : []), ...fields.filter(({ id }) => id !== order?.id)].slice(0, COLUMNS);

/** The filters with this one in place of the last one for the same field. Null drops it. */
export const withFilter = (
  filters: Array<FieldFilter>,
  fieldId: string,
  next: FieldFilter | null,
): Array<FieldFilter> => [
  ...filters.filter((filter) => filter.fieldId !== fieldId),
  ...(next ? [next] : []),
];

/** What a filter says on its chip, such as “Hours: from 10”. */
export function filterInWords(filter: FieldFilter, field: SalesField | undefined): string {
  if (!field) {
    return "Deleted field";
  }
  const { name, type, choices } = field;
  const write = (value: FieldValue | null) => value !== null && writeValue(type, value);
  switch (filter.by) {
    case "none":
      return `${name}: ${NO_FIELD_VALUE}`;
    case "words":
      return `${name}: “${filter.words}”`;
    case "range": {
      const [from, to] = [write(filter.from), write(filter.to)];
      if (from && to) {
        return `${name}: ${from} to ${to}`;
      }
      return from ? `${name}: from ${from}` : `${name}: up to ${to}`;
    }
    case "choice":
      return `${name}: ${filter.choices
        .map((id) =>
          id === "none"
            ? NO_FIELD_VALUE
            : (choices.find((choice) => choice.id === id)?.name ?? "Deleted choice"),
        )
        .join(", ")}`;
  }
}
