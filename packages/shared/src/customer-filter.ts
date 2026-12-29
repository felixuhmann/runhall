import { z } from "zod";
import { uuid as id } from "./contracts.ts";
import { relationship } from "./customer-contracts.ts";
import type { CompanySummary, ContactSummary } from "./customer-contracts.ts";
import type { SalesField } from "./sales-field-contracts.ts";
import { fieldFilter, fieldTexts, fieldsMatch } from "./sales-field-filter.ts";
import { hasWords } from "./text.ts";

const NONE = "none";
export const ownerFilter = z.array(z.union([z.enum(["me", NONE]), id]));

/** Values of one field are alternatives, and all fields have to fit. An empty field allows everything. */
export const companyFilter = z.object({
  relationship: z.array(relationship),
  /** `me` is whoever looks. */
  owner: ownerFilter,
  label: z.array(z.union([z.literal(NONE), id])),
  fields: z.array(fieldFilter),
});
export type CompanyFilter = z.infer<typeof companyFilter>;
export const noCompanyFilter: CompanyFilter = {
  relationship: [],
  owner: [],
  label: [],
  fields: [],
};

export const contactFilter = z.object({
  owner: ownerFilter,
  contact: z.array(z.enum(["allowed", "never"])),
  fields: z.array(fieldFilter),
});
export type ContactFilter = z.infer<typeof contactFilter>;
export const noContactFilter: ContactFilter = { owner: [], contact: [], fields: [] };

export const fits = <Value>(allowed: Array<Value>, value: Value) =>
  allowed.length === 0 || allowed.includes(value);
export const isOwned = (
  allowed: CompanyFilter["owner"],
  owner: CompanySummary["owner"],
  me: string | null,
) => fits(allowed, owner?.userId ?? NONE) || (allowed.includes("me") && owner?.userId === me);

/** `me` is null when nobody is `me`. */
export const companyMatches = (
  { relationship: now, owner, labels, fields }: CompanySummary,
  filter: CompanyFilter,
  me: string | null,
) =>
  fits(filter.relationship, now) &&
  isOwned(filter.owner, owner, me) &&
  (labels.length === 0
    ? fits(filter.label, NONE)
    : labels.some((label) => fits(filter.label, label.id))) &&
  fieldsMatch(fields, filter.fields);

export const contactMatches = (
  { owner, doNotContact, fields }: ContactSummary,
  filter: ContactFilter,
  me: string | null,
) =>
  isOwned(filter.owner, owner, me) &&
  fits(filter.contact, doNotContact ? "never" : "allowed") &&
  fieldsMatch(fields, filter.fields);

export const customerOrder = z.enum(["name", "lastContact"]);
export type CustomerOrder = z.infer<typeof customerOrder>;
/** The newest contact first, and those without one last. They come by name, and so stay in one day. */
export const customersInOrder = <Row extends Pick<CompanySummary, "lastContact">>(
  rows: Array<Row>,
  order: CustomerOrder,
): Array<Row> =>
  order === "name"
    ? rows
    : rows.toSorted((one, other) => {
        const [day, otherDay] = [one.lastContact?.day ?? "", other.lastContact?.day ?? ""];
        return day > otherDay ? -1 : day < otherDay ? 1 : 0;
      });

/** Whether every word is somewhere in it, also in what `own` fields say. */
export const companyHasWords = (
  { name, website, domain, about, labels, mainContact, fields }: CompanySummary,
  words: string,
  own: Array<SalesField>,
) =>
  hasWords(
    [
      name,
      website,
      domain,
      about,
      mainContact?.name ?? null,
      ...labels.map((label) => label.name),
      ...fieldTexts(fields, own),
    ],
    words,
  );
export const contactHasWords = (
  { name, role, company, emails, phone, link, fields }: ContactSummary,
  words: string,
  own: Array<SalesField>,
) =>
  hasWords(
    [name, role, company?.name ?? null, phone, link, ...emails, ...fieldTexts(fields, own)],
    words,
  );
