import {
  day,
  emailAddress,
  fieldTarget,
  formatNumber,
  importProperties,
  oneLine,
  pageTextInput,
  webUrl,
} from "@company/shared";
import type { CsvTable, FieldType, SalesField, SalesKind } from "@company/shared";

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

type Read<Value> = (cell: string) => Value | null;
const parsed =
  <Value>(schema: { safeParse: (cell: unknown) => { data?: Value } }): Read<Value> =>
  (cell) =>
    schema.safeParse(cell).data ?? null;
/** Line breaks and other characters of a cell that a line cannot have. */
const inOneLine = (cell: string) => cell.replaceAll(/[\p{Cc}\p{Cs}\s]+/gu, " ").trim();

export const readLine: Read<string> = (cell) => parsed(oneLine(""))(inOneLine(cell));
export const readPhone: Read<string> = (cell) => parsed(oneLine("").max(40))(inOneLine(cell));
export const readText = parsed(pageTextInput.shape.body);
export const readEmail = parsed(emailAddress);
/** Also `kestrel.example`, without `https://`. */
export const readUrl: Read<string> = (cell) =>
  parsed(webUrl)(
    /^[a-z][a-z\d+.-]*:\/\//iu.test(cell) || !cell.includes(".") ? cell : `https://${cell}`,
  );
/** Whether a name is written as the address of a website. */
export const isDomain = (name: string) => /^(?:[\p{L}\p{N}-]+\.)+\p{L}{2,}$/u.test(name);
export const partsOf = (cell: string, separator: RegExp) =>
  cell
    .split(separator)
    .map((part) => part.trim())
    .filter((part) => part !== "");

const YES = new Set(["yes", "true", "1", "x", "ja", "wahr", "y"]);
const NO = new Set(["no", "false", "0", "nein", "falsch", "n"]);
export const readYesNo: Read<boolean> = (cell) => {
  const word = cell.toLowerCase();
  return YES.has(word) ? true : NO.has(word) ? false : null;
};

/** Without currencies, spaces and what the Swiss put between thousands. */
const digitsOf = (cell: string) =>
  cell.replaceAll(/[\s'’\p{Sc}]|^\p{L}{3}|\p{L}{3}$/gu, "").replace("−", "-");
/**
 * How the numbers of a column are written. A mark that comes last or only once before other than
 * three digits is that of decimals. Without either, the mark between the cells of the file tells.
 */
function hasDecimalComma(cells: Array<string>, delimiter: string): boolean {
  for (const cell of cells.map(digitsOf)) {
    const [comma, dot] = [cell.lastIndexOf(","), cell.lastIndexOf(".")];
    if (comma >= 0 && dot >= 0) {
      return comma > dot;
    }
    const mark = comma >= 0 ? "," : ".";
    const parts = cell.split(mark);
    if (parts.length > 2) {
      return mark === ".";
    }
    if (parts.length === 2 && parts[1]?.length !== 3) {
      return mark === ",";
    }
  }
  return delimiter === ";";
}
const NUMBER = /^-?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/u;
export function numberReader(cells: Array<string>, delimiter: string): Read<number> {
  const decimalComma = hasDecimalComma(cells, delimiter);
  return (cell) => {
    const text = digitsOf(cell);
    const english = decimalComma
      ? text.replaceAll(/[.,]/gu, (mark) => (mark === "," ? "." : ","))
      : text;
    return NUMBER.test(english) ? Number(english.replaceAll(",", "")) : null;
  };
}
/** In hundredths. Nobody writes a tenth of a cent, so three digits after a mark are thousands. */
export function amountReader(cells: Array<string>, delimiter: string): Read<number> {
  const read = numberReader(cells, delimiter);
  return (cell) => {
    const text = digitsOf(cell);
    const amount = /^\d{1,3}(?:[.,]\d{3})$/u.test(text)
      ? Number(text.replace(/[.,]/u, ""))
      : read(cell);
    return amount === null || amount < 0 ? null : Math.round(amount * 100);
  };
}

const TIME = /[T ]\d{1,2}:\d{2}.*$/u;
const SLASHES = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4}|\d{2})$/u;
const isoOf = (year = "", month = "", date = "") =>
  parsed(day)(
    `${year.length === 2 ? `20${year}` : year}-${month.padStart(2, "0")}-${date.padStart(2, "0")}`,
  );
/**
 * `2027-01-29`, `29.01.2027` or with slashes, where a day above 12 anywhere in the column shows what
 * comes first. Without one, a file with semicolons has the day first and any other the month.
 */
export function dayReader(cells: Array<string>, delimiter: string): Read<string> {
  const both = cells.flatMap((cell) => {
    const match = SLASHES.exec(cell.replace(TIME, ""));
    return match ? [[Number(match[1]), Number(match[2])] as const] : [];
  });
  const dayFirst =
    both.some(([first]) => first > 12) ||
    (delimiter === ";" && !both.some(([, second]) => second > 12));
  return (cell) => {
    const text = cell.replace(TIME, "");
    const [, date, month, year] = /^(\d{1,2})\.\s?(\d{1,2})\.\s?(\d{4}|\d{2})$/u.exec(text) ?? [];
    if (date) {
      return isoOf(year, month, date);
    }
    const [, first, second, last] = SLASHES.exec(text) ?? [];
    return first
      ? dayFirst
        ? isoOf(last, second, first)
        : isoOf(last, first, second)
      : parsed(day)(text);
  };
}

const CHOICE_LIMIT = 30;
/** The types of a new field that every value of a column fits. */
export function typesFor(cells: Array<string>, delimiter: string): Array<FieldType> {
  if (cells.length === 0) {
    return [];
  }
  const every = (read: Read<unknown>) => cells.every((cell) => read(cell) !== null);
  return [
    ...(every(readLine) ? (["text"] as const) : []),
    ...(every(numberReader(cells, delimiter)) ? (["number"] as const) : []),
    ...(every(dayReader(cells, delimiter)) ? (["date"] as const) : []),
    ...(new Set(cells.map((cell) => cell.toLowerCase())).size <= CHOICE_LIMIT &&
    every(parsed(oneLine("").max(40)))
      ? (["choice"] as const)
      : []),
  ];
}

const dayText = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: "UTC" });
export const sayDay = (iso: string) => dayText.format(new Date(iso));
export const sayNumber = formatNumber;

/** What a column has, without empty cells. */
export const cellsOf = ({ rows }: Pick<CsvTable, "rows">, index: number): Array<string> =>
  rows.map(({ cells }) => cells[index] ?? "").filter((cell) => cell !== "");
