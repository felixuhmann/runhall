import { day, emailAddress, oneLine, webUrl } from "@company/shared";
import type { CsvTable, FieldType } from "@company/shared";

/** Null for a cell that it cannot read. */
export type Read<Value> = (cell: string) => Value | null;
const parsed =
  <Value>(schema: { safeParse: (cell: unknown) => { data?: Value } }): Read<Value> =>
  (cell) =>
    schema.safeParse(cell).data ?? null;
/** Line breaks and other characters of a cell that a line cannot have. */
const inOneLine = (cell: string) => cell.replaceAll(/[\p{Cc}\p{Cs}\s]+/gu, " ").trim();

export const readLine: Read<string> = (cell) => parsed(oneLine(""))(inOneLine(cell));
export const readPhone: Read<string> = (cell) => parsed(oneLine("").max(40))(inOneLine(cell));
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
  if (YES.has(word)) {
    return true;
  }
  return NO.has(word) ? false : null;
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
    if (!first) {
      return parsed(day)(text);
    }
    return dayFirst ? isoOf(last, second, first) : isoOf(last, first, second);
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

/** What a column has, without empty cells. */
export const cellsOf = ({ rows }: Pick<CsvTable, "rows">, index: number): Array<string> =>
  rows.map(({ cells }) => cells[index] ?? "").filter((cell) => cell !== "");
