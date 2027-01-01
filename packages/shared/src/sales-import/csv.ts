import Papa from "papaparse";

export interface CsvRow {
  /** Its number in a spreadsheet, where the header is row 1. */
  number: number;
  cells: Array<string>;
}
export interface CsvTable {
  header: Array<string>;
  rows: Array<CsvRow>;
  delimiter: string;
}

/** Spreadsheets of Windows save CSV in the characters of Western Europe unless asked for UTF-8. */
function decode(bytes: Uint8Array): string {
  const [first, second] = bytes;
  if ((first === 0xff && second === 0xfe) || (first === 0xfe && second === 0xff)) {
    return new TextDecoder(first === 0xff ? "utf-16le" : "utf-16be").decode(bytes);
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

/** The one that cuts the most of the first rows like the header. Texts have commas more often. */
function delimiterOf(text: string): string {
  let best = { delimiter: ",", even: 0 };
  for (const delimiter of ["\t", ";", ","]) {
    const [header = [], ...rows] = Papa.parse<Array<string>>(text, { delimiter, preview: 20 }).data;
    const even =
      header.length < 2 ? 0 : 1 + rows.filter((row) => row.length === header.length).length;
    if (even > best.even) {
      best = { delimiter, even };
    }
  }
  return best.delimiter;
}

const isZip = (bytes: Uint8Array) => bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03;

/** The table of a CSV file, or in a sentence why there is none. Lines without anything do not count. */
export function readCsv(bytes: Uint8Array): CsvTable | string {
  if (isZip(bytes)) {
    return "This is no CSV file. Open it in your spreadsheet and save it as CSV.";
  }
  const text = decode(bytes);
  if (text.includes("\0")) {
    return "This is no CSV file.";
  }
  const delimiter = delimiterOf(text);
  const { data, errors } = Papa.parse<Array<string>>(text, { delimiter });
  const open = errors.find(({ type }) => type === "Quotes");
  if (open) {
    return `The quotes in row ${(open.row ?? 0) + 1} do not match.`;
  }
  const [header, ...rows] = data
    .map((cells, index) => ({ number: index + 1, cells: cells.map((cell) => cell.trim()) }))
    .filter(({ cells }) => cells.length > 1 || cells[0] !== "");
  if (!header || rows.length === 0) {
    return "This file has no rows below its header.";
  }
  return {
    header: header.cells.map((name, index) => name || `Column ${index + 1}`),
    rows,
    delimiter,
  };
}

/** How a spreadsheet of this language expects numbers, and what stands between the cells then. */
export const usesDecimalComma = (locale?: string) =>
  new Intl.NumberFormat(locale).formatToParts(1.5).some(({ value }) => value === ",");

const formula = /^[=+\-@＝＋－＠\t\r]/u;

/**
 * A file that a spreadsheet opens and `readCsv` reads again. A tab in front of a text that looks like
 * a formula keeps it a text, and reading takes it away.
 */
export function writeCsv(table: Array<Array<string | number | null>>, decimalComma: boolean): Blob {
  const cells = table.map((row) =>
    row.map((cell) => {
      if (typeof cell === "number") {
        return String(cell).replace(".", decimalComma ? "," : ".");
      }
      return cell !== null && formula.test(cell) ? `\t${cell}` : (cell ?? "");
    }),
  );
  const text = Papa.unparse(cells, { delimiter: decimalComma ? ";" : ",", quotes: true });
  return new Blob([`\u{FEFF}${text}\r\n`], { type: "text/csv;charset=utf-8" });
}
