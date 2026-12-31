import { domainOfEmail, emailAddress, nameOfDomain } from "@company/shared";
import type { Company, CompanySummary, CreateCompanyInput } from "@company/shared";
import { addressFrom } from "@/features/pages/model/address";

/** What an address in a list says, without the parts that all have. */
export const shortAddress = (url: string) =>
  url.replace(/^https?:\/\/(?:www\.)?/u, "").replace(/\/$/u, "");

/** Someone may leave out the https:// at the beginning. */
export const typedAddress = (text: string) => (text.trim() ? (addressFrom(text) ?? text) : null);

type NewCompany = Omit<CreateCompanyInput, "id">;
/** All but its ID, which whoever sends it makes. */
export const newCompany = (known: Pick<NewCompany, "name"> & Partial<NewCompany>): NewCompany => ({
  website: null,
  about: null,
  relationship: "prospect",
  ownerId: null,
  labelIds: [],
  ...known,
});

/** The company that an address speaks of, or the name of a new one. Null for one at a mail provider. */
export function companyOfEmail(
  email: string,
  companies: Array<CompanySummary>,
): { known: CompanySummary } | { name: string } | null {
  const { data: address } = emailAddress.safeParse(email);
  const domain = address === undefined ? null : domainOfEmail(address);
  if (domain === null) {
    return null;
  }
  const known = companies.find((company) => company.domain === domain);
  return known ? { known } : { name: nameOfDomain(domain) };
}

/** Whether an earlier try, whose answer got lost, made the company as it is asked for now. */
export const isCompanyAsSent = (
  made: Pick<Company, "name" | "website" | "about" | "relationship" | "owner" | "labels">,
  sent: CreateCompanyInput,
) =>
  made.name === sent.name &&
  made.website === sent.website &&
  made.about === sent.about &&
  made.relationship === sent.relationship &&
  (made.owner?.userId ?? null) === sent.ownerId &&
  made.labels.length === sent.labelIds.length &&
  made.labels.every(({ id }) => sent.labelIds.includes(id));
