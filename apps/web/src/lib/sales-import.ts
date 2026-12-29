import {
  can,
  fieldTarget,
  fieldTypeName,
  importProperties,
  leftOutText,
  newFieldTarget,
} from "@company/shared";
import type { ImportPreview, Role, SalesField, SalesImport, SalesKind } from "@company/shared";
import { countRecords } from "./customers.ts";

type Column = ImportPreview["columns"][number];
export interface Goal {
  value: string;
  label: string;
}

/** Stands for a column or a stage that is left out. */
export const LEFT_OUT = "left_out";

/** Where a column can go: a property, a field of the team, or a new field for those who can make one. */
export function goalsOf(
  { name, newFields }: Column,
  kind: SalesKind,
  fields: Array<SalesField>,
  role: Role,
): { properties: Array<Goal>; fields: Array<Goal>; newFields: Array<Goal> } {
  return {
    properties: Object.entries<string>(importProperties[kind]).map(([value, label]) => ({
      value,
      label,
    })),
    fields: fields.map((field) => ({ value: fieldTarget(field.id), label: field.name })),
    newFields: can(role, "workspace.edit")
      ? newFields.map((type) => ({
          value: newFieldTarget(type),
          label: `New field: ${name} (${fieldTypeName[type].toLowerCase()})`,
        }))
      : [],
  };
}

/** What the button that imports says. Null when the file has nothing for the workspace. */
export function importAction(
  { newCount, filledCount }: Pick<ImportPreview, "newCount" | "filledCount">,
  kind: SalesKind,
): string | null {
  return newCount > 0
    ? `Import ${countRecords(kind, newCount)}`
    : filledCount > 0
      ? `Fill in ${countRecords(kind, filledCount)}`
      : null;
}

const known: Record<SalesKind, string> = {
  company: "Same domain or name.",
  contact: "Same email address.",
  deal: "Same name and company.",
};
/** The three numbers of an import, before it and after it. */
export function countsOf(
  {
    newCount,
    knownCount,
    leftOutCount,
    companyCount,
  }: Pick<SalesImport, "newCount" | "knownCount" | "leftOutCount" | "companyCount">,
  kind: SalesKind,
  preview?: ImportPreview,
): Array<{ count: number; label: string; note: string }> {
  const companies =
    preview && preview.usedCompanyCount > 0
      ? `at ${countRecords("company", preview.usedCompanyCount)}, ${companyCount.toLocaleString("en")} of them new`
      : companyCount > 0
        ? `with ${companyCount === 1 ? "1 new company" : `${companyCount.toLocaleString("en")} new companies`}`
        : "";
  return [
    {
      count: newCount,
      label: `New ${countRecords(kind, newCount).split(" ").at(-1) ?? ""}`,
      note: newCount > 0 ? companies : "",
    },
    {
      count: knownCount,
      label: "Already here",
      note: knownCount > 0 ? `${known[kind]} Only empty fields are filled.` : "",
    },
    {
      count: leftOutCount,
      label: "Left out",
      note:
        preview?.leftOut
          .map(({ reason, count }) =>
            preview.leftOut.length === 1
              ? leftOutText(reason, kind)
              : `${count.toLocaleString("en")} × ${leftOutText(reason, kind)}`,
          )
          .join(" · ") ?? "",
    },
  ];
}
