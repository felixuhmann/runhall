import { expect, it } from "vite-plus/test";
import { readCsv, writeCsv } from "./csv.ts";

const utf8 = (text: string) => new TextEncoder().encode(text);
const read = (bytes: Uint8Array) => {
  const table = readCsv(bytes);
  return typeof table === "string" ? table : { ...table, rows: table.rows.map((row) => row.cells) };
};

it.each([
  ["a comma", ","],
  ["a semicolon", ";"],
  ["a tab", "\t"],
])("reads a file with %s between the cells", (_, delimiter) => {
  const lines = [
    ["Name", "City"],
    ["Anna Berg", "Graz"],
    ["Kai", "Linz"],
  ];
  expect(read(utf8(lines.map((line) => line.join(delimiter)).join("\r\n")))).toEqual({
    header: ["Name", "City"],
    rows: [
      ["Anna Berg", "Graz"],
      ["Kai", "Linz"],
    ],
    delimiter,
  });
});

it("reads quotes, line breaks inside them, and short rows", () => {
  expect(read(utf8('Name;About\n"Berg; ""Anna""";"One\ntwo"\nKai'))).toMatchObject({
    rows: [['Berg; "Anna"', "One\ntwo"], ["Kai"]],
  });
});

it("is not misled by commas in the texts", () => {
  expect(read(utf8("Name;City, country\nAnna;Graz, Austria"))).toMatchObject({
    header: ["Name", "City, country"],
    rows: [["Anna", "Graz, Austria"]],
  });
  expect(read(utf8("Name\nAnna"))).toMatchObject({ header: ["Name"], rows: [["Anna"]] });
});

it("reads files with and without a byte order mark, and those of Windows", () => {
  const text = "Name;Ort\nJürgen Größ;Köln";
  const expected = { header: ["Name", "Ort"], rows: [["Jürgen Größ", "Köln"]] };
  const windows = Uint8Array.from(text, (character) => character.charCodeAt(0));
  const wide = Uint8Array.from([
    0xff,
    0xfe,
    ...Array.from(text).flatMap((character) => [character.charCodeAt(0), 0]),
  ]);
  for (const bytes of [utf8(text), utf8(`\u{FEFF}${text}`), windows, wide]) {
    expect(read(bytes)).toMatchObject(expected);
  }
});

it("numbers the rows as a spreadsheet does, and names a column without a name", () => {
  expect(readCsv(utf8("Name,,City\n\nAnna,x,Graz\n,,\n"))).toEqual({
    header: ["Name", "Column 2", "City"],
    rows: [
      { number: 3, cells: ["Anna", "x", "Graz"] },
      { number: 4, cells: ["", "", ""] },
    ],
    delimiter: ",",
  });
});

it("says why it cannot read a file", () => {
  expect(readCsv(Uint8Array.from([0x50, 0x4b, 0x03, 0x04]))).toContain("save it as CSV");
  expect(readCsv(utf8("a,b\0"))).toBe("This is no CSV file.");
  expect(readCsv(utf8('Name,City\nAnna,"Graz'))).toBe("The quotes in row 2 do not match.");
  expect(readCsv(utf8("Name,City\n"))).toBe("This file has no rows below its header.");
});

it.each([true, false])("writes what it reads again, and no formulas", async (decimalComma) => {
  const formulas = ["=1+1", "+43 1 234", "-x", "@SUM(A1)", "＝1"];
  const blob = writeCsv(
    [["Name", "Value", "About"], ...formulas.map((it) => [it, -1.5, null])],
    decimalComma,
  );
  const bytes = new Uint8Array(await blob.arrayBuffer());
  expect([...bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
  const text = new TextDecoder().decode(bytes);
  expect(text).not.toMatch(/(?:^|[;,])"[=+@＝]/mu);
  expect(read(bytes)).toMatchObject({
    header: ["Name", "Value", "About"],
    rows: formulas.map((it) => [it, decimalComma ? "-1,5" : "-1.5", ""]),
  });
});
