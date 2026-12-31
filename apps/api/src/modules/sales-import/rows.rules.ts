import {
  dealSource,
  dealSourceName,
  relationship,
  relationshipName,
  valueIn,
} from "@company/shared";
import type {
  CsvRow,
  FieldValue,
  Label,
  LeftOutReason,
  Relationship,
  SalesField,
  SalesKind,
} from "@company/shared";
import { partsOf, readEmail, readLine, readPhone, readUrl, readYesNo } from "./cells.rules.ts";
import { ignore } from "./columns.rules.ts";
import type { Column, Property } from "./columns.rules.ts";
import { byName, keyOf, nothing } from "./subjects.rules.ts";
import type { Additions, ImportWorld, Subject, Values } from "./subjects.rules.ts";

/** A contact as a cell names it. */
export interface Mention {
  column: Column;
  text: string;
}
/** What one row says, after everything that cannot be used was left out. */
export interface Draft {
  row: CsvRow;
  name: string | null;
  firstName: string | null;
  lastName: string | null;
  isNameLong: boolean;
  relationship: Relationship | null;
  /** As written in the file. */
  stage: string | null;
  company: string | null;
  companyWebsite: string | null;
  contacts: Array<Mention>;
  sentBy: Mention | null;
  adds: Additions;
}

/** Whom each row is about, or why it is left out. */
export type Outcomes = Map<Draft, Subject | LeftOutReason>;

/** Whom and what the workspace has by these names. */
interface Named {
  label: (name: string) => Label | undefined;
  /** By name or email address. */
  member: (name: string) => { id: string } | undefined;
}
export const namedIn = ({ labels, members }: ImportWorld): Named => ({
  label: byName(labels),
  member: byName([...members, ...members.map(({ id, email }) => ({ id, name: email }))]),
});

const wordOf = <Value extends string>(names: Record<Value, string>, values: ReadonlyArray<Value>) =>
  byName(values.map((value) => ({ value, name: names[value] })));
const relationshipNamed = wordOf(relationshipName, relationship.options);
const sourceNamed = wordOf(dealSourceName, dealSource.options);
/** What HubSpot calls those that are no customers yet. */
const LEADS = new Set([
  "subscriber",
  "lead",
  "marketing qualified lead",
  "sales qualified lead",
  "opportunity",
]);
const readRelationship = (cell: string): Relationship | null =>
  LEADS.has(keyOf(cell)) ? "prospect" : (relationshipNamed(cell)?.value ?? null);

const addressIn = /[^\s<>(),;]+@[^\s<>(),;]+/gu;
const AMOUNT_LIMIT = 100_000_000_000;

/** Puts what a cell says into the draft, where the first column that says it counts. */
type Take = (cell: string, draft: Draft, column: Column, named: Named) => void;

const toValue =
  <Key extends keyof Values>(
    key: Key,
    read: (cell: string, column: Column, named: Named) => Values[Key] | null,
  ): Take =>
  (cell, { adds: { values } }, column, named) => {
    const value = read(cell, column, named);
    if (value === null || value === undefined) {
      ignore(column, cell);
    } else {
      values[key] ??= value;
    }
  };
const toDraft =
  <Key extends "company" | "companyWebsite" | "relationship">(
    key: Key,
    read: (cell: string) => Draft[Key] | null,
  ): Take =>
  (cell, draft, column) => {
    const value = read(cell);
    if (value === null) {
      ignore(column, cell);
    }
    draft[key] ??= value;
  };
const toAmount =
  (key: "once" | "monthly"): Take =>
  (cell, { adds: { values } }, column) => {
    const amount = column.readNumber?.(cell) ?? null;
    if (amount === null || amount > AMOUNT_LIMIT) {
      ignore(column, cell);
    } else if (amount !== 0) {
      // Other tools write 0 for no value.
      values[key] ??= amount;
    }
  };

const TAKE: Record<Property, Take> = {
  name: (cell, draft) => {
    const name = readLine(cell);
    draft.isNameLong ||= name === null;
    draft.name ??= name;
  },
  firstName: (cell, draft) => {
    draft.firstName ??= readLine(cell) ?? "";
  },
  lastName: (cell, draft) => {
    draft.lastName ??= readLine(cell) ?? "";
  },
  company: toDraft("company", readLine),
  companyWebsite: toDraft("companyWebsite", readUrl),
  website: toValue("website", readUrl),
  link: toValue("link", readUrl),
  about: toValue("about", readLine),
  role: toValue("role", readLine),
  phone: toValue("phone", readPhone),
  description: toValue("description", (cell) => cell.replaceAll(/\r\n?/gu, "\n").slice(0, 100_000)),
  owner: toValue("ownerId", (cell, _column, { member }) => member(cell)?.id ?? null),
  relationship: toDraft("relationship", readRelationship),
  source: toValue("source", (cell) => sourceNamed(cell)?.value ?? null),
  doNotContact: (cell, { adds: { values } }, column) => {
    const isSaid = readYesNo(cell);
    if (isSaid === null) {
      ignore(column, cell);
    } else if (isSaid) {
      values.doNotContact = true;
    }
  },
  once: toAmount("once"),
  monthly: toAmount("monthly"),
  closesOn: toValue("closesOn", (cell, { readDay }) => readDay?.(cell) ?? null),
  email: (cell, { adds }, column) => {
    for (const part of partsOf(cell, /[;,\s]+/u)) {
      const address = readEmail(part);
      if (address === null) {
        ignore(column, part);
      } else {
        adds.emails.add(address);
      }
    }
  },
  label: (cell, { adds }, column, { label: named }) => {
    // The name of a label can have a comma.
    const parts = partsOf(cell, /[;|]/u).flatMap((part) =>
      named(part) ? [part] : partsOf(part, /,/u),
    );
    for (const part of parts) {
      const label = named(part);
      if (label) {
        adds.labelIds.add(label.id);
      } else {
        ignore(column, part);
      }
    }
  },
  stage: (cell, draft) => {
    draft.stage ??= cell.slice(0, 200);
  },
  contact: (cell, draft, column) => {
    const texts = cell.match(addressIn) ?? partsOf(cell, /[;,]/u);
    draft.contacts.push(...texts.map((text) => ({ column, text })));
  },
  sentBy: (cell, draft, column) => {
    draft.sentBy ??= { column, text: cell.match(addressIn)?.[0] ?? cell };
  },
};

function fieldValueOf(cell: string, field: SalesField, column: Column): FieldValue | null {
  switch (field.type) {
    case "text":
      return readLine(cell);
    case "number": {
      const value = column.readNumber?.(cell) ?? null;
      return value === null ? null : (valueIn(field).safeParse(value).data ?? null);
    }
    case "date":
      return column.readDay?.(cell) ?? null;
    case "choice":
      return field.choices.find((it) => keyOf(it.name) === keyOf(cell))?.id ?? null;
  }
}
function takeField(cell: string, { adds }: Draft, column: Column, field: SalesField) {
  const value = fieldValueOf(cell, field, column);
  if (value === null) {
    ignore(column, cell);
  } else if (!adds.fields.has(field.id)) {
    adds.fields.set(field.id, value);
  }
}

export function draftOf(row: CsvRow, columns: Array<Column>, named: Named): Draft {
  const draft: Draft = {
    row,
    name: null,
    firstName: null,
    lastName: null,
    isNameLong: false,
    relationship: null,
    stage: null,
    company: null,
    companyWebsite: null,
    contacts: [],
    sentBy: null,
    adds: nothing(),
  };
  for (const [index, column] of columns.entries()) {
    const cell = row.cells[index] ?? "";
    if (cell !== "" && column.field) {
      takeField(cell, draft, column, column.field);
    } else if (cell !== "" && column.property) {
      TAKE[column.property](cell, draft, column, named);
    }
  }
  const both = [draft.firstName, draft.lastName].filter(Boolean).join(" ");
  if (both !== "") {
    draft.name ??= readLine(both);
    draft.isNameLong ||= draft.name === null;
  }
  return draft;
}

/** Why nobody can tell what a row is about, or null. */
export function whyUnnamed(
  { row, name, isNameLong, adds }: Draft,
  kind: SalesKind,
): LeftOutReason | null {
  const isNamed =
    name !== null ||
    (kind === "company" && adds.values.website !== undefined) ||
    (kind === "contact" && adds.emails.size > 0);
  if (isNamed) {
    return null;
  }
  if (row.cells.every((cell) => cell === "")) {
    return "empty";
  }
  return isNameLong ? "long_name" : "no_name";
}
