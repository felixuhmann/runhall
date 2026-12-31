import { IMPORT_DAYS, fieldTypeName, importProperties, leftOutText } from "@company/shared";
import type { Change, ImportPreview, SalesField, SalesKind } from "@company/shared";
import { MANY } from "../sales-fields/by-name.rules.ts";
import { typeInWords } from "../sales-fields/sales-fields.text.ts";
import { listOf } from "../tools/wording.text.ts";
import { importedSales } from "./sales-import.schemas.ts";

export function importChange(tool: string, output: unknown): Change | null {
  if (tool !== "import_customers") {
    return null;
  }
  const { data } = importedSales.safeParse(output);
  const [text = ""] = String(output).split("\n");
  return { kind: "salesImport", ...(data ?? { did: "imported", text, importId: null }) };
}

export const inFull = (count: number) => count.toLocaleString("en");
export const countOf = (count: number, kind: SalesKind) =>
  `${inFull(count)} ${count === 1 ? kind : MANY[kind]}`;

/** What a column goes to, by the name that people see. */
function targetName(kind: SalesKind, to: string, fields: Array<SalesField>): string {
  const own = Object.entries<string>(importProperties[kind]).find(([property]) => property === to);
  const type = Object.entries(fieldTypeName).find(([it]) => to === `new:${it}`)?.[1];
  return (
    own?.[1] ??
    fields.find(({ id }) => to === `field:${id}`)?.name ??
    `a new field, ${type?.toLowerCase() ?? to}`
  );
}

const line = (name: string, isThere: boolean, value: string) => (isThere ? [{ name, value }] : []);

/** What an import does, for the card. All of it by name, so that the same names mean the same import. */
export function importInWords(
  preview: ImportPreview,
  kind: SalesKind,
  fields: Array<SalesField>,
  made: Array<SalesField>,
): Array<{ name: string; value: string }> {
  const { newCount, knownCount, filledCount, leftOutCount, companyCount, usedCompanyCount } =
    preview;
  const companies =
    usedCompanyCount === 0
      ? ""
      : ` at ${countOf(usedCompanyCount, "company")}, ${inFull(companyCount)} of them new`;
  const [used, unused] = [
    preview.columns.flatMap(({ name, to }) =>
      to === null ? [] : [`${name} → ${targetName(kind, to, fields)}`],
    ),
    preview.columns.flatMap(({ name, to }) => (to === null ? [name] : [])),
  ];
  return [
    { name: "New", value: `${countOf(newCount, kind)}${companies}` },
    ...line(
      "Already here",
      knownCount > 0,
      `${inFull(knownCount)}. ${inFull(filledCount)} of them get what they do not have yet, and nothing is overwritten.`,
    ),
    ...line(
      "In several rows",
      preview.repeatedCount > 0,
      `${inFull(preview.repeatedCount)} rows are about one that an earlier row has`,
    ),
    ...line(
      "Left out",
      leftOutCount > 0,
      preview.leftOut
        .map(({ reason, count, rows }) => {
          const more = count > rows.length ? " and more" : "";
          return `${leftOutText(reason, kind)}: ${inFull(count)} (row ${rows.join(", ")}${more})`;
        })
        .join("\n"),
    ),
    ...line("Columns", used.length > 0, used.join("\n")),
    ...line(
      `New fields of ${MANY[kind]}`,
      made.length > 0,
      made.map((field) => `${field.name}: ${typeInWords(field)}`).join("\n"),
    ),
    ...line("Columns left out", unused.length > 0, unused.join(", ")),
    ...line(
      "One company",
      preview.together.length > 0,
      preview.together
        .map(({ names, domain }) => `${listOf(names)}${domain === null ? "" : ` (${domain})`}`)
        .join("\n"),
    ),
    ...line(
      "Cannot be used",
      preview.ignored.length > 0,
      preview.ignored
        .map(({ column, count, example }) => `${column}: ${inFull(count)}, such as “${example}”`)
        .join("\n"),
    ),
    { name: "Undo", value: `Anyone can undo it for ${IMPORT_DAYS} days.` },
  ];
}

/** The same before anything is decided, with what the file has and what is still to choose. */
export function previewInWords(
  preview: ImportPreview,
  kind: SalesKind,
  {
    fields,
    made,
    stages,
  }: {
    fields: Array<SalesField>;
    made: Array<SalesField>;
    stages: Array<{ id: string; name: string }>;
  },
): string {
  const properties = [
    ...Object.values<string>(importProperties[kind]),
    ...fields.filter((field) => field.kind === kind).map(({ name }) => name),
  ];
  const { newCount, knownCount, leftOutCount, rowCount, file } = preview;
  return [
    `Looked at ${file}: ${inFull(rowCount)} rows, ${countOf(newCount, kind)} to add, ${inFull(knownCount)} here already, ${inFull(leftOutCount)} left out. Nothing was imported.`,
    ...importInWords(preview, kind, fields, made).map(({ name, value }) => `${name}: ${value}`),
    "What the columns have:",
    ...preview.columns.map(({ name, example, readAs, newFields }) => {
      const types = newFields.length > 0 ? `, fits a new field of ${newFields.join(", ")}` : "";
      return `- ${name}: ${example === null ? "empty" : `such as “${example}”${readAs === null ? "" : `, read as ${readAs}`}`}${types}`;
    }),
    ...(preview.stages.length > 0
      ? [
          `Stages that this workspace does not have, to give one of ${listOf(stages.map(({ name }) => name))}:`,
          ...preview.stages.map(({ name, count, to }) => {
            const chosen = stages.find(({ id }) => id === to)?.name;
            return `- ${name}: ${inFull(count)} rows${chosen === undefined ? "" : `, goes to ${chosen}`}`;
          }),
        ]
      : []),
    `A column can go to ${listOf(properties)}.`,
  ].join("\n");
}

const dayText = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: "UTC" });
export const sayDay = (iso: string) => dayText.format(new Date(iso));
