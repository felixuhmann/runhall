import {
  can,
  fieldTarget,
  fieldTypeName,
  importProperties,
  leftOutText,
  newFieldTarget,
} from "@company/shared";
import type {
  ImportPreview,
  Role,
  SalesField,
  SalesImport,
  SalesImportDetail,
  SalesKind,
} from "@company/shared";
import { countRecords } from "@/features/customers/model/names";
import { formatNames } from "@/lib/format/names";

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
  if (newCount > 0) {
    return `Import ${countRecords(kind, newCount)}`;
  }
  return filledCount > 0 ? `Fill in ${countRecords(kind, filledCount)}` : null;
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
  const newCompanies =
    companyCount === 1 ? "1 new company" : `${companyCount.toLocaleString("en")} new companies`;
  const along = companyCount > 0 ? `with ${newCompanies}` : "";
  const companies =
    preview && preview.usedCompanyCount > 0
      ? `at ${countRecords("company", preview.usedCompanyCount)}, ${companyCount.toLocaleString("en")} of them new`
      : along;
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

const namesOf = (fields: Array<{ name: string }>) =>
  `${fields.length === 1 ? "field" : "fields"} ${formatNames(fields.map(({ name }) => `“${name}”`))}`;
/** What undoing does with the new fields, one sentence for those that go and one for the others. */
export function newFieldsInWords({
  fields,
  isUndone,
}: Pick<SalesImportDetail, "fields" | "isUndone">): Array<string> {
  const [going, staying] = [
    fields.filter(({ stays }) => !stays),
    fields.filter(({ stays }) => stays),
  ];
  const one = staying.length === 1;
  const stays = one ? "stays" : "stay";
  return [
    ...(going.length > 0 ? [`Undoing deletes the new ${namesOf(going)}.`] : []),
    ...(staying.length > 0
      ? [
          `The new ${namesOf(staying)} ${isUndone ? "stayed" : stays}, because somebody changed ${one ? "it" : "them"} or something still has a value there.`,
        ]
      : []),
  ];
}

export const inFull = (count: number) => count.toLocaleString("en");

export type Same = ImportPreview["together"][number];
export const quotedNames = ({ names }: Same) => formatNames(names.map((name) => `“${name}”`));
export const whyTogether = ({ domain }: Same) =>
  domain === null ? "" : `They share the domain ${domain}.`;

export const newOnes = ({ kind, newCount, companyCount }: SalesImport) =>
  formatNames([
    ...(newCount > 0 ? [countRecords(kind, newCount)] : []),
    ...(companyCount > 0 ? [countRecords("company", companyCount)] : []),
  ]);
