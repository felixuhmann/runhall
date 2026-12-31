import {
  closesInWords,
  dealSourceName,
  dealStateName,
  formatMonthOf,
  importProperties,
  lostReasonName,
  relationshipName,
  usesDecimalComma,
  writeCsv,
} from "@company/shared";
import type {
  CompanySummary,
  ContactSummary,
  Currency,
  DealSummary,
  FieldValues,
  SalesField,
  SalesReport,
} from "@company/shared";

type Cell = string | number | null;
type Column<Row> = [name: string, read: (row: Row) => Cell];
export type Table = Array<Array<Cell>>;

const { company: ofCompany, contact: ofContact, deal: ofDeal } = importProperties;
const LAST_CONTACT = "Last contact";
const several = (parts: Array<string>) => (parts.length === 0 ? null : parts.join("; "));
const units = (hundredths: number | null) => (hundredths === null ? null : hundredths / 100);
const labelsOf = ({ labels }: Pick<CompanySummary, "labels">) =>
  several(labels.map(({ name }) => name));

/** A choice by its name, and the rest as it is. */
const ownValue = ({ id, type, choices }: SalesField, values: FieldValues): Cell => {
  const value = values[id] ?? null;
  return type === "choice" ? (choices.find((it) => it.id === value)?.name ?? null) : value;
};

const tableOf =
  <Row extends { fields: FieldValues }>(columns: Array<Column<Row>>) =>
  (rows: Array<Row>, fields: Array<SalesField>): Table => [
    [...columns, ...fields].map((column) => ("name" in column ? column.name : column[0])),
    ...rows.map((row) => [
      ...columns.map(([, read]) => read(row)),
      ...fields.map((field) => ownValue(field, row.fields)),
    ]),
  ];

/** Everything that the table knows, under the names that an import recognizes. */
export const companiesTable = tableOf<CompanySummary>([
  [ofCompany.name, ({ name }) => name],
  [ofCompany.website, ({ website }) => website],
  [ofCompany.about, ({ about }) => about],
  [ofCompany.relationship, ({ relationship }) => relationshipName[relationship]],
  ["Main contact", ({ mainContact }) => mainContact?.name ?? null],
  [ofCompany.owner, ({ owner }) => owner?.name ?? null],
  [ofCompany.label, labelsOf],
  [LAST_CONTACT, ({ lastContact }) => lastContact?.day ?? null],
]);
export const contactsTable = tableOf<ContactSummary>([
  [ofContact.name, ({ name }) => name],
  [ofContact.email, ({ emails }) => several(emails)],
  [ofContact.role, ({ role }) => role],
  [ofContact.company, ({ company }) => company?.name ?? null],
  [ofContact.phone, ({ phone }) => phone],
  [ofContact.link, ({ link }) => link],
  [ofContact.owner, ({ owner }) => owner?.name ?? null],
  [ofContact.doNotContact, ({ doNotContact }) => (doNotContact ? "Yes" : "No")],
  [LAST_CONTACT, ({ lastContact }) => lastContact?.day ?? null],
]);
export const dealsTable = tableOf<DealSummary>([
  [ofDeal.name, ({ name }) => name],
  [ofDeal.company, ({ company }) => company.name],
  [ofDeal.stage, ({ state, stage }) => (state === "open" ? stage.name : dealStateName[state])],
  [ofDeal.once, ({ once }) => units(once)],
  [ofDeal.monthly, ({ monthly }) => units(monthly)],
  [ofDeal.closesOn, ({ closesOn }) => closesOn],
  ["Won or lost on", ({ closedOn }) => closedOn],
  ["Reason", ({ lostReason }) => (lostReason === null ? null : lostReasonName[lostReason])],
  ["Starts", ({ startsOn }) => startsOn],
  ["Ends", ({ endsOn }) => endsOn],
  ["Project", ({ project }) => project?.name ?? null],
  [ofDeal.contact, ({ mainContact }) => mainContact?.name ?? null],
  [ofDeal.sentBy, ({ sentBy }) => sentBy?.name ?? null],
  [ofDeal.source, ({ source }) => (source === null ? null : dealSourceName[source])],
  [ofDeal.owner, ({ owner }) => owner?.name ?? null],
  [ofDeal.label, labelsOf],
  [LAST_CONTACT, ({ lastContact }) => lastContact?.day ?? null],
]);

interface ReportRow {
  part: string;
  name: string;
  deals?: number;
  closed?: number;
  once?: number;
  monthly?: number;
  percent?: number | null;
  days?: number | null;
}
/** What Reports shows, with a row for each number or bar. */
export function reportTable(report: SalesReport, currency: Currency): Table {
  const { won, wonMonthly, lost, share, daysToWin, months, open, sources, reasons } = report;
  const figures = "Won and lost";
  const expected = "Open deals, by expected month";
  const whyLost = "Why we lost";
  const rows: Array<ReportRow> = [
    { part: figures, name: "Won once", ...won },
    { part: figures, name: "Won monthly", ...wonMonthly },
    {
      part: figures,
      name: "Deals won",
      deals: won.deals,
      closed: won.deals + lost,
      percent: share,
    },
    { part: figures, name: "Days to win", days: daysToWin },
    ...months.map(({ month, deals, once }) => ({
      part: "Won once, by month",
      name: formatMonthOf(month),
      deals,
      once,
    })),
    { part: expected, name: "All", deals: open.deals, once: open.once, monthly: open.monthly },
    ...open.months.map(({ closes, deals, once, monthly }) => ({
      part: expected,
      name: closesInWords(closes),
      deals,
      once,
      monthly,
    })),
    ...sources.map(({ source, won: deals, closed }) => ({
      part: "Where won deals came from",
      name: source ? dealSourceName[source] : "No source",
      deals,
      closed,
    })),
    { part: whyLost, name: "All", deals: lost },
    ...reasons.map(({ reason, deals }) => ({ part: whyLost, name: lostReasonName[reason], deals })),
  ];
  return [
    [
      "Part",
      "Name",
      "Deals",
      "Closed deals",
      `Once in ${currency}`,
      `Monthly in ${currency}`,
      "Percent won",
      "Days to win",
    ],
    ...rows.map(({ part, name, deals, closed, once, monthly, percent, days }) => [
      part,
      name,
      deals ?? null,
      closed ?? null,
      units(once ?? null),
      units(monthly ?? null),
      percent ?? null,
      days ?? null,
    ]),
  ];
}

/** Saves it as a file that the spreadsheet of this person opens. */
export function download(name: string, table: Table) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(writeCsv(table, usesDecimalComma()));
  link.download = `${name}.csv`;
  link.click();
  URL.revokeObjectURL(link.href);
}
