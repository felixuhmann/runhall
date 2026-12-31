import { fieldTarget, importProperties, newFieldTarget } from "@company/shared";
import type { CsvTable, FieldType, SalesField, SalesKind } from "@company/shared";
import {
  amountReader,
  cellsOf,
  dayReader,
  numberReader,
  readLine,
  typesFor,
} from "./cells.rules.ts";
import type { Read } from "./cells.rules.ts";
import { byName, keyOf } from "./subjects.rules.ts";

const plain = (text: string) =>
  text
    .normalize("NFD")
    .replaceAll(/\p{M}/gu, "")
    .toLowerCase()
    .replaceAll(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** How other tools name what a column holds, in English and German, as `plain` writes it. */
const COMMON = {
  owner: "besitzer|zustandig|verantwortlich|inhaber|betreuer|assigned to|account owner",
  label: "label|tag|tags|etiketten",
};
const FIRM =
  "company|company name|firma|firmenname|unternehmen|organization|organisation|account|account name|associated company|kunde|organization name|customer";
const FIRM_SITE =
  "website|website url|company domain name|company domain|domain|web|homepage|url|webseite|internetseite|organization website";
const SYNONYMS: Record<SalesKind, Record<string, string>> = {
  company: {
    ...COMMON,
    name: FIRM,
    website: FIRM_SITE,
    about: "description|beschreibung|info|short description|notes|notiz",
    relationship: "lifecycle stage|type|status|beziehung|typ",
  },
  contact: {
    owner: COMMON.owner,
    name: "full name|contact|contact name|kontakt|ansprechpartner|vollstandiger name|display name|person",
    firstName: "vorname|given name",
    lastName: "nachname|surname|family name|familienname",
    email:
      "e mail|mail|email address|e mail address|e mail adresse|email 1|e mail 1 value|email work|email home|email other|mailadresse|additional email addresses|work email",
    role: "position|job title|title|jobtitel|funktion|rolle|titel",
    company: FIRM,
    companyWebsite: FIRM_SITE,
    phone:
      "phone number|telefon|telefonnummer|mobile|mobile phone number|mobile phone|handy|mobil|phone work|phone mobile|phone 1 value|tel",
    link: "linkedin|linkedin url|linkedin profile|profile|profil",
    doNotContact:
      "unsubscribed|unsubscribed from all email|opted out|kein kontakt|nicht kontaktieren",
  },
  deal: {
    ...COMMON,
    name: "deal name|title|titel|opportunity|opportunity name|auftrag",
    company: `${FIRM}|associated company primary`,
    companyWebsite: FIRM_SITE,
    stage: "deal stage|phase|status|verkaufsphase|pipeline stage",
    once: "value|amount|betrag|wert|summe|deal value|volumen",
    monthly: "monthly value|mrr|monatlich|monthly recurring revenue",
    closesOn:
      "close date|closing date|expected close date|abschlussdatum|erwartetes abschlussdatum|closes on",
    contact:
      "contact|contact person|associated contact|kontakt|ansprechpartner|contact name|person",
    sentBy: "referred by|empfohlen von",
    source: "lead source|original source|quelle|herkunft|deal source|source channel",
    description: "deal description|beschreibung|notes|notizen|notiz",
  },
};
/** Pipedrive puts these before the names of its columns, HubSpot before some. */
const PREFIXES: Record<SalesKind, RegExp> = {
  company: /^(?:organization|organisation|company|firmen?) (?!domain)/u,
  contact: /^(?:person|contact|kontakt) (?!person)/u,
  deal: /^(?:deal) /u,
};

const wordsFor = (kind: SalesKind) =>
  new Map([
    ...Object.entries(SYNONYMS[kind]).flatMap(([property, words]) =>
      words.split("|").map((word) => [word, property] as const),
    ),
    ...Object.entries(importProperties[kind]).map(
      ([property, name]) => [plain(name), property] as const,
    ),
  ]);
/** What more than one column can go to without asking. */
const SEVERAL = new Set(["email", "label", "phone"]);

/** Where each column goes, by its name. Null for one that nobody can tell. */
export function guessTargets(
  kind: SalesKind,
  header: Array<string>,
  fields: Array<SalesField>,
): Array<string | null> {
  const words = wordsFor(kind);
  const own = new Map(
    fields.flatMap(({ id, name, kind: of }) =>
      of === kind ? [[plain(name), fieldTarget(id)] as const] : [],
    ),
  );
  const names = new Set(Object.values<string>(importProperties[kind]).map(plain));
  const guesses = header.map((name) => {
    const word = plain(name);
    const bare = word.replace(PREFIXES[kind], "");
    return names.has(word)
      ? words.get(word)
      : (own.get(word) ?? words.get(word) ?? words.get(bare));
  });
  return guesses.map((target, index) =>
    target === undefined || (!SEVERAL.has(target) && guesses.indexOf(target) < index)
      ? null
      : target,
  );
}

type Properties = typeof importProperties;
export type Property = { [Kind in SalesKind]: keyof Properties[Kind] }[SalesKind];

/** A column of the file, with where it goes. It is left out without a property or a field. */
export interface Column {
  name: string;
  /** Without empty ones. */
  cells: Array<string>;
  /** The types of a new field that every value fits. */
  newFields: Array<FieldType>;
  /** As chosen, or else as guessed. */
  to: string | null;
  property: Property | null;
  field: SalesField | null;
  /** Amounts in hundredths. Null when it goes to nothing that is a number. */
  readNumber: Read<number> | null;
  readDay: Read<string> | null;
  /** How many of its values cannot be used, and the first of them. */
  ignored: { count: number; example: string } | null;
}
/** Counts a value that cannot be used. It keeps only the first, because a file can have very many. */
export function ignore(column: Column, value: string) {
  const { count, example } = column.ignored ?? { count: 0, example: value };
  column.ignored = { count: count + 1, example };
}
export const isMoney = ({ property }: Pick<Column, "property">) =>
  property === "once" || property === "monthly";

const isProperty = (kind: SalesKind, to: string): to is Property =>
  Object.hasOwn(importProperties[kind], to);
const newNameOf = (header: string) => (readLine(header) ?? "").slice(0, 40).trim();

function newField(
  { kind, name, type }: { kind: SalesKind; name: string; type: FieldType },
  cells: Array<string>,
  newId: () => string,
): SalesField {
  const written = byName(cells.map((cell) => ({ name: cell })));
  const names = new Set(cells.map((cell) => written(cell)?.name ?? cell));
  return {
    id: newId(),
    kind,
    name,
    type,
    choices: type === "choice" ? [...names].map((it) => ({ id: newId(), name: it })) : [],
  };
}

function numbersIn(
  { cells, property, field }: Pick<Column, "cells" | "property" | "field">,
  delimiter: string,
): Read<number> | null {
  if (isMoney({ property })) {
    return amountReader(cells, delimiter);
  }
  return field?.type === "number" ? numberReader(cells, delimiter) : null;
}

/**
 * Every column with where it goes, and the fields to make for them. Null when one goes to no
 * property, field or fitting type of this kind.
 */
export function readColumns(
  table: CsvTable,
  { kind, columns: chosen }: { kind: SalesKind; columns: Array<string | null> | null },
  fields: Array<SalesField>,
  newId: () => string,
): { columns: Array<Column>; made: Array<SalesField> } | null {
  const { header, delimiter } = table;
  const targets = chosen ?? guessTargets(kind, header, fields);
  if (targets.length !== header.length) {
    return null;
  }
  const own = fields.filter((it) => it.kind === kind);
  const isTaken = byName(own);
  const made: Array<SalesField> = [];
  const columns: Array<Column> = [];
  for (const [index, name] of header.entries()) {
    const cells = cellsOf(table, index);
    const newName = newNameOf(name);
    const newFields = newName === "" || isTaken(newName) ? [] : typesFor(cells, delimiter);
    const to = targets[index] ?? null;
    const property = to !== null && isProperty(kind, to) ? to : null;
    let field = own.find(({ id }) => fieldTarget(id) === to) ?? null;
    if (to !== null && !property && !field) {
      const type = newFields.find((it) => newFieldTarget(it) === to);
      if (!type || made.some((it) => keyOf(it.name) === keyOf(newName))) {
        return null;
      }
      field = newField({ kind, name: newName, type }, cells, newId);
      made.push(field);
    }
    columns.push({
      name,
      cells,
      newFields,
      to,
      property,
      field,
      readNumber: numbersIn({ cells, property, field }, delimiter),
      readDay:
        property === "closesOn" || field?.type === "date" ? dayReader(cells, delimiter) : null,
      ignored: null,
    });
  }
  return { columns, made };
}
