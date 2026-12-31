import { z } from "zod";
import { instant, id } from "../primitives.ts";
import { fieldType } from "../sales-fields/field.ts";
import { author, salesKind, salesRef } from "../threads/conversation.ts";
import type { SalesKind } from "../threads/conversation.ts";

export const IMPORT_ROW_LIMIT = 10_000;
export const IMPORT_COLUMN_LIMIT = 200;
export const IMPORT_SIZE_LIMIT = 5_000_000;
/** How long someone can take an import back. */
export const IMPORT_DAYS = 30;

/** What a column of a file can hold, by its name on the screen and in an export. */
export const importProperties = {
  company: {
    name: "Name",
    website: "Website",
    about: "About",
    relationship: "Relationship",
    owner: "Owner",
    label: "Labels",
  },
  contact: {
    name: "Name",
    firstName: "First name",
    lastName: "Last name",
    email: "Email",
    role: "Role",
    company: "Company",
    companyWebsite: "Company website",
    phone: "Phone",
    link: "Link",
    owner: "Owner",
    doNotContact: "Do not contact",
  },
  deal: {
    name: "Name",
    company: "Company",
    companyWebsite: "Company website",
    stage: "Stage",
    once: "Value once",
    monthly: "Value a month",
    closesOn: "Closing day",
    contact: "Contacts",
    sentBy: "Sent by",
    source: "Source",
    owner: "Owner",
    label: "Labels",
    description: "Description",
  },
} as const satisfies Record<SalesKind, Record<string, string>>;

/** A property, `field:` with the ID of an own field, or `new:` with the type of a field to make. */
const importTarget = z.string().max(60);
export const fieldTarget = (fieldId: string) => `field:${fieldId}`;
export const newFieldTarget = (type: z.infer<typeof fieldType>) => `new:${type}`;

/** Where each column goes, in the order of the file. Null leaves it out. */
const columns = z.array(importTarget.nullable()).max(IMPORT_COLUMN_LIMIT);
/** Which stage a word in the file means, in small letters. Those that are named like it need none. */
const stages = z.record(z.string().max(200), id);
export const previewImportInput = z.object({
  /** What each row is. */
  kind: salesKind,
  fileId: id,
  /** Null guesses from the header. */
  columns: columns.nullable(),
  stages,
});
export type PreviewImportInput = z.infer<typeof previewImportInput>;
/** The client picks the ID, so that repeating the request imports nothing twice. */
export const importInput = previewImportInput.extend({ id, columns });
export type ImportInput = z.infer<typeof importInput>;

const leftOutReason = z.enum([
  "empty",
  "no_name",
  "long_name",
  "no_company",
  "no_stage",
  "in_trash",
  "company_in_trash",
]);
export type LeftOutReason = z.infer<typeof leftOutReason>;
export const leftOutText = (reason: LeftOutReason, kind: SalesKind): string =>
  ({
    empty: "Empty",
    no_name: {
      company: "No name and no website",
      contact: "No name and no email address",
      deal: "No name",
    }[kind],
    long_name: "The name is longer than 200 characters",
    no_company: "No company",
    no_stage: "No stage of yours",
    in_trash: "In Trash",
    company_in_trash: "Its company is in Trash",
  })[reason];

const counts = {
  /** Of the kind of the file. */
  newCount: z.int(),
  /** Rows about one that was there. */
  knownCount: z.int(),
  leftOutCount: z.int(),
  /** New companies that contacts or deals bring along. */
  companyCount: z.int(),
};
export const importPreview = z.object({
  file: z.string(),
  rowCount: z.int(),
  ...counts,
  /** How many of those that are there get something that they do not have. */
  filledCount: z.int(),
  /** Rows about one that an earlier row has already. They add what that one leaves empty. */
  repeatedCount: z.int(),
  /** All companies of the contacts or deals, also those that are there. */
  usedCompanyCount: z.int(),
  columns: z.array(
    z.object({
      name: z.string(),
      example: z.string().nullable(),
      /** What an amount, a number or a day is read as, when that is not obvious. */
      readAs: z.string().nullable(),
      to: importTarget.nullable(),
      /** The types of a new field that its values fit. */
      newFields: z.array(fieldType),
    }),
  ),
  /** With the numbers that the rows have in a spreadsheet, the first ones only. */
  leftOut: z.array(z.object({ reason: leftOutReason, count: z.int(), rows: z.array(z.int()) })),
  /** Different names in the file that are one company. */
  together: z.array(z.object({ names: z.array(z.string()), domain: z.string().nullable() })),
  /** The stages in the file that are none of the workspace. `to` is what someone chose instead. */
  stages: z.array(z.object({ name: z.string(), count: z.int(), to: id.nullable() })),
  /** Values that cannot be used. The rest of their rows is imported. */
  ignored: z.array(z.object({ column: z.string(), count: z.int(), example: z.string() })),
});
export type ImportPreview = z.infer<typeof importPreview>;

export const salesImport = z.object({
  id,
  kind: salesKind,
  file: z.string(),
  by: author,
  at: instant,
  ...counts,
  isUndone: z.boolean(),
  /** How long it can be undone. */
  daysLeft: z.int(),
});
export type SalesImport = z.infer<typeof salesImport>;
export const salesImportDetail = salesImport.extend({
  /** What somebody changed since, by name. Undoing leaves it, or did. */
  changed: z.array(salesRef),
  /**
   * The fields that it made and that are still there. Undoing deletes one unless somebody changed it
   * or something keeps a value in it, also in Trash.
   */
  fields: z.array(z.object({ id, name: z.string(), stays: z.boolean() })),
});
export type SalesImportDetail = z.infer<typeof salesImportDetail>;
