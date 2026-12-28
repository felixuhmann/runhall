import { z } from "zod";
import { uuid as id } from "./contracts.ts";
import { relationship } from "./customer-contracts.ts";
import type { CompanySummary, ContactSummary } from "./customer-contracts.ts";

const NONE = "none";
export const ownerFilter = z.array(z.union([z.enum(["me", NONE]), id]));

/** Values of one field are alternatives, and all fields have to fit. An empty field allows everything. */
export const companyFilter = z.object({
  relationship: z.array(relationship),
  /** `me` is whoever looks. */
  owner: ownerFilter,
  label: z.array(z.union([z.literal(NONE), id])),
});
export type CompanyFilter = z.infer<typeof companyFilter>;
export const noCompanyFilter: CompanyFilter = { relationship: [], owner: [], label: [] };

export const contactFilter = z.object({
  owner: ownerFilter,
  contact: z.array(z.enum(["allowed", "never"])),
});
export type ContactFilter = z.infer<typeof contactFilter>;
export const noContactFilter: ContactFilter = { owner: [], contact: [] };

export const fits = <Value>(allowed: Array<Value>, value: Value) =>
  allowed.length === 0 || allowed.includes(value);
export const isOwned = (
  allowed: CompanyFilter["owner"],
  owner: CompanySummary["owner"],
  me: string | null,
) => fits(allowed, owner?.userId ?? NONE) || (allowed.includes("me") && owner?.userId === me);

/** `me` is null when nobody is `me`. */
export const companyMatches = (
  { relationship: now, owner, labels }: CompanySummary,
  filter: CompanyFilter,
  me: string | null,
) =>
  fits(filter.relationship, now) &&
  isOwned(filter.owner, owner, me) &&
  (labels.length === 0
    ? fits(filter.label, NONE)
    : labels.some((label) => fits(filter.label, label.id)));

export const contactMatches = (
  { owner, doNotContact }: ContactSummary,
  filter: ContactFilter,
  me: string | null,
) => isOwned(filter.owner, owner, me) && fits(filter.contact, doNotContact ? "never" : "allowed");

/** For comparing words. Accents, capitals and quotation marks do not count, and models like to add the last. */
const plain = (text: string) =>
  text
    .normalize("NFD")
    .replaceAll(/[\p{M}"'“”„‘’]/gu, "")
    .toLowerCase();
export const hasWords = (texts: Array<string | null>, words: string) => {
  const text = plain(texts.filter((part) => part !== null).join("\n"));
  return plain(words)
    .split(/\s+/u)
    .every((word) => text.includes(word));
};

/** Whether every word is somewhere in it. */
export const companyHasWords = (
  { name, website, domain, about, labels, mainContact }: CompanySummary,
  words: string,
) =>
  hasWords(
    [name, website, domain, about, mainContact?.name ?? null, ...labels.map((label) => label.name)],
    words,
  );
export const contactHasWords = (
  { name, role, company, emails, phone, link }: ContactSummary,
  words: string,
) => hasWords([name, role, company?.name ?? null, phone, link, ...emails], words);
