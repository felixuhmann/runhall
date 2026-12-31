import { expect, it } from "vite-plus/test";
import { amountReader, dayReader, numberReader, readUrl, typesFor } from "./cells.rules.ts";
import { guessTargets } from "./columns.rules.ts";

const fields = [
  {
    id: "0a000000-0000-4000-8000-000000000001",
    kind: "contact" as const,
    name: "Status",
    type: "text" as const,
    choices: [],
  },
];

it("guesses where the columns of a spreadsheet go, also in German", () => {
  expect(
    guessTargets(
      "contact",
      ["Vorname", "Nachname", "E-Mail", "Firma", "Telefon", "Status", "Zeile"],
      fields,
    ),
  ).toEqual(["firstName", "lastName", "email", "company", "phone", `field:${fields[0]?.id}`, null]);
  expect(guessTargets("company", ["Unternehmen", "Webseite", "Status"], fields)).toEqual([
    "name",
    "website",
    "relationship",
  ]);
});

it("guesses the columns of an export from HubSpot", () => {
  expect(
    guessTargets(
      "contact",
      [
        "Record ID",
        "First Name",
        "Last Name",
        "Email",
        "Phone Number",
        "Contact owner",
        "Associated Company",
        "Job Title",
      ],
      [],
    ),
  ).toEqual([null, "firstName", "lastName", "email", "phone", "owner", "company", "role"]);
  expect(
    guessTargets(
      "company",
      ["Company name", "Company Domain Name", "Company owner", "Lifecycle Stage"],
      [],
    ),
  ).toEqual(["name", "website", "owner", "relationship"]);
  expect(
    guessTargets(
      "deal",
      [
        "Deal Name",
        "Deal Stage",
        "Close Date",
        "Deal owner",
        "Amount",
        "Associated Contact",
        "Associated Company",
      ],
      [],
    ),
  ).toEqual(["name", "stage", "closesOn", "owner", "once", "contact", "company"]);
});

it("guesses the columns of an export from Pipedrive", () => {
  expect(
    guessTargets(
      "contact",
      [
        "Person - Name",
        "Person - Email - Work",
        "Person - Email - Home",
        "Person - Phone - Work",
        "Person - Organization",
        "Person - Owner",
      ],
      [],
    ),
  ).toEqual(["name", "email", "email", "phone", "company", "owner"]);
  expect(
    guessTargets(
      "deal",
      [
        "Deal - Title",
        "Deal - Organization",
        "Deal - Contact person",
        "Deal - Stage",
        "Deal - Value",
        "Deal - Currency of Value",
        "Deal - Expected close date",
      ],
      [],
    ),
  ).toEqual(["name", "company", "contact", "stage", "once", null, "closesOn"]);
  expect(guessTargets("company", ["Organization - Name", "Organization - Label"], [])).toEqual([
    "name",
    "label",
  ]);
});

it.each([
  [["1,234.50", "7"], ",", "1,234.50", 1234.5],
  [["1.234,50", "7"], ",", "1.234,50", 1234.5],
  [["12,5"], ",", "12,5", 12.5],
  // Only the other rows, or the kind of file, tell what this means.
  [["1.234", "0,5"], ",", "1.234", 1234],
  [["1.234"], ";", "1.234", 1234],
  [["1.234"], ",", "1.234", 1.234],
  [["1'250.75"], ",", "1'250.75", 1250.75],
  [["-3"], ",", "-3", -3],
  [["12 apples"], ",", "12 apples", null],
])("reads the numbers of %j", (cells, delimiter, cell, expected) => {
  expect(numberReader(cells, delimiter)(cell)).toBe(expected);
});

it("reads amounts in hundredths, with or without a currency", () => {
  for (const [cell, expected] of [
    ["€128,500", 12_850_000],
    ["128.500", 12_850_000],
    ["1800", 180_000],
    ["EUR 99.90", 9990],
    ["-5", null],
  ] as const) {
    expect(amountReader([cell], ",")(cell)).toBe(expected);
  }
  expect(amountReader(["1.800,50 €"], ";")("1.800,50 €")).toBe(180_050);
});

it("reads days, and learns from the whole column what comes first", () => {
  expect(dayReader([], ",")("2027-01-29 14:30")).toBe("2027-01-29");
  expect(dayReader([], ",")("9.1.2027")).toBe("2027-01-09");
  expect(dayReader(["02/03/2027", "29/03/2027"], ",")("02/03/2027")).toBe("2027-03-02");
  expect(dayReader(["02/03/2027"], ",")("02/03/2027")).toBe("2027-02-03");
  expect(dayReader(["02/03/2027"], ";")("02/03/2027")).toBe("2027-03-02");
  expect(dayReader([], ",")("31.2.2027")).toBeNull();
});

it("takes a website without https, and nothing that is none", () => {
  expect(readUrl("kestrel.example")).toBe("https://kestrel.example/");
  expect(readUrl("http://kestrel.example/a")).toBe("http://kestrel.example/a");
  expect(readUrl("none")).toBeNull();
});

it("offers the types of a new field that all values fit", () => {
  expect(typesFor(["warm", "cold"], ",")).toEqual(["text", "choice"]);
  expect(typesFor(["1", "2.5"], ",")).toEqual(["text", "number", "choice"]);
  expect(typesFor(["2027-01-29"], ",")).toEqual(["text", "date", "choice"]);
  expect(
    typesFor(
      Array.from({ length: 31 }, (_, n) => `Text ${n}`),
      ",",
    ),
  ).toEqual(["text"]);
  expect(typesFor([], ",")).toEqual([]);
});
