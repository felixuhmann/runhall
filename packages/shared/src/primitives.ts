import { z } from "zod";

/** Browsers may send an ID in capitals. PostgreSQL and every comparison here use small letters. */
export const id = z.uuid().toLowerCase();
export const email = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email("Enter a valid email address.").max(254));
export const instant = z.iso.datetime();
export const versionNumber = z.int().positive();

/** Control characters and halves of characters, which PostgreSQL cannot store or would replace. */
export const UNPRINTABLE = "This contains characters that cannot be saved.";
export const printable = /^[^\p{Cc}\p{Cs}]*$/u;
export const printableLines = /^(?:[^\p{Cc}\p{Cs}]|[\t\n])*$/u;

export const name = z
  .string()
  .trim()
  .min(1, "Enter a name.")
  .max(80, "Use 80 characters or fewer.");
export const timeZone = z.string().refine((value) => {
  try {
    return Boolean(new Intl.DateTimeFormat("en", { timeZone: value }));
  } catch {
    return false;
  }
}, "Choose a time zone from the list.");

/** All of them count in hundredths. */
export const currency = z.enum([
  "EUR",
  "USD",
  "GBP",
  "CHF",
  "AUD",
  "BRL",
  "CAD",
  "CZK",
  "DKK",
  "INR",
  "MXN",
  "NOK",
  "NZD",
  "PLN",
  "RON",
  "SEK",
  "SGD",
  "ZAR",
]);
export type Currency = z.infer<typeof currency>;

/** `missing` is what to say when it is empty. */
export const oneLine = (missing: string) =>
  z
    .string()
    .trim()
    .min(1, missing)
    .max(200, "Use 200 characters or fewer.")
    .regex(printable, UNPRINTABLE);

/** A day and never a moment, such as 2027-01-05. PostgreSQL has no year 0. */
export const day = z.iso.date().refine((value) => !value.startsWith("0000"), "Choose a day.");

const QUESTION_LENGTH = 10_000;
/** Empty for a message of files alone. */
export const messageText = z
  .string()
  .trim()
  .overwrite((text) => text.replaceAll(/\r\n?/gu, "\n"))
  .max(QUESTION_LENGTH, `Use ${QUESTION_LENGTH.toLocaleString("en")} characters or fewer.`)
  .regex(printableLines, UNPRINTABLE);
export const words = (missing: string) => messageText.refine((text) => text !== "", missing);

/** Where a page of threads ended. */
export const lastSeen = z.object({ at: instant, id });

export const byId = <Row extends { id: string }>(rows: Array<Row>): ReadonlyMap<string, Row> =>
  new Map(rows.map((row) => [row.id, row]));

export const distinctIds = z.array(id).overwrite((ids) => [...new Set(ids)]);
