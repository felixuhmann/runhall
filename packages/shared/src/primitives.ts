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
