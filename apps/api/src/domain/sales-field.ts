import type { FieldValues, SalesField } from "@company/shared";

/** As the database gives it. */
export type FieldRow = SalesField;
export type ChoiceRow = FieldRow["choices"][number];
export type FieldKind = FieldRow["kind"];
export type StoredValue = FieldValues[string];
