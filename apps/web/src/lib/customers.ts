import {
  companyFilter,
  contactFilter,
  domainOfEmail,
  emailAddress,
  nameOfDomain,
  noCompanyFilter,
  noContactFilter,
  relationshipName,
} from "@company/shared";
import type {
  ChangeCompanyInput,
  ChangeContactInput,
  Company,
  CompanyActivity,
  CompanyFilter,
  CompanySummary,
  Contact,
  ContactActivity,
  ContactFilter,
  ContactSummary,
  CreateCompanyInput,
  CustomerKind,
  CustomerRef,
} from "@company/shared";
import { parseAsString, parseAsStringLiteral, useQueryStates } from "nuqs";
import { codeOf } from "./api.ts";
import { listOf } from "./issues.ts";
import { explain } from "./messages.ts";
import { addressFrom } from "./pages.ts";

export const manyCustomers: Record<CustomerKind, string> = {
  company: "companies",
  contact: "contacts",
};

export const salesPath = (workspaceId: string) => `/w/${workspaceId}/sales`;
export const salesTrashPath = (workspaceId: string) => `${salesPath(workspaceId)}/trash`;
export const customersPath = (workspaceId: string, kind: CustomerKind, view: View = "all") =>
  `${salesPath(workspaceId)}/${manyCustomers[kind]}${view === "all" ? "" : `?view=${view}`}`;
export const customerPath = (workspaceId: string, { kind, id }: Pick<CustomerRef, "kind" | "id">) =>
  `${customersPath(workspaceId, kind)}/${id}`;

const views = ["all", "mine"] as const;
export type View = (typeof views)[number];
export const customerViewName: Record<CustomerKind, Record<View, string>> = {
  company: { all: "Companies", mine: "My companies" },
  contact: { all: "Contacts", mine: "My contacts" },
};

const list = {
  view: parseAsStringLiteral(views).withDefault("all"),
  /** Words to find. */
  find: parseAsString.withDefault(""),
};
const { relationship, owner, label } = companyFilter.shape;
const companyAddress = {
  ...list,
  relationship: listOf(relationship.element),
  owner: listOf(owner.element),
  label: listOf(label.element),
};
const contactAddress = {
  ...list,
  owner: listOf(contactFilter.shape.owner.element),
  contact: listOf(contactFilter.shape.contact.element),
};
export const useCompanyAddress = () => useQueryStates(companyAddress);
export const useContactAddress = () => useQueryStates(contactAddress);
export const useCustomerView = () => useQueryStates({ view: list.view })[0].view;
/** What clears everything that hides something of a view. */
export const allCompanies: CompanyFilter & { find: string } = { ...noCompanyFilter, find: "" };
export const allContacts: ContactFilter & { find: string } = { ...noContactFilter, find: "" };

/** Those of a view. `mine` are the ones that this person owns. */
export const customersIn = <Row extends CompanySummary | ContactSummary>(
  view: View,
  rows: Array<Row>,
  userId: string,
) => (view === "mine" ? rows.filter((row) => row.owner?.userId === userId) : rows);

/** Such as “set the phone number to …”, and never what an address or a number was before. */
const describeText = (what: string, { from, to }: { from: string | null; to: string | null }) =>
  to === null
    ? `removed the ${what} ${from ?? ""}`
    : from === null
      ? `set the ${what} to ${to}`
      : `changed the ${what} from ${from} to ${to}`;

type Common = Extract<CompanyActivity, ContactActivity>;
function describeCommon(line: Common, kind: CustomerKind): string {
  const who = line.by.name;
  switch (line.kind) {
    case "created":
      return `${who} added this ${kind}`;
    case "name":
      return `${who} renamed it from “${line.from}” to “${line.to}”`;
    case "owner":
      return line.to
        ? line.from
          ? `${who} changed the owner from ${line.from.name} to ${line.to.name}`
          : `${who} made ${line.to.name} the owner`
        : `${who} removed the owner ${line.from?.name ?? ""}`;
    case "owner_left":
      return `${line.who.name} left the workspace, so this ${kind} has no owner`;
    case "trashed":
      return `${who} moved it to Trash`;
    case "restored":
      return `${who} restored it from Trash`;
  }
}

const nameOf = (other: { name: string | null } | null, kind: CustomerKind) =>
  other?.name ?? `a deleted ${kind}`;

export function describeCompanyActivity(line: CompanyActivity): string {
  const who = line.by.name;
  switch (line.kind) {
    case "website":
      return `${who} ${describeText("website", line)}`;
    case "about":
      return `${who} ${line.to === null ? "removed" : line.from === null ? "wrote" : "changed"} what it does`;
    case "relationship":
      return `${who} moved it from ${relationshipName[line.from]} to ${relationshipName[line.to]}`;
    case "mainContact":
      return line.to
        ? `${who} made ${nameOf(line.to, "contact")} the main contact`
        : `${who} removed ${nameOf(line.from, "contact")} as the main contact`;
    case "label":
      return `${who} ${line.added ? "added" : "removed"} the label ${line.label.name}`;
    default:
      return describeCommon(line, "company");
  }
}

export function describeContactActivity(line: ContactActivity): string {
  const who = line.by.name;
  switch (line.kind) {
    case "role":
      return `${who} ${describeText("role", line)}`;
    case "phone":
      return `${who} ${describeText("phone number", line)}`;
    case "link":
      return `${who} ${describeText("link", line)}`;
    case "email":
      return line.from === null
        ? `${who} added the address ${line.to ?? ""}`
        : `${who} ${describeText("address", line)}`;
    case "company":
      return line.to
        ? `${who} moved them to ${nameOf(line.to, "company")}`
        : `${who} took them out of ${nameOf(line.from, "company")}`;
    case "doNotContact":
      return line.to
        ? `${who} marked them as Do not contact`
        : `${who} removed the mark Do not contact`;
    default:
      return describeCommon(line, "contact");
  }
}

const NOT_SAVED = "Your change was not saved.";
const gone = (kind: CustomerKind) => `Someone moved this ${kind} to Trash or deleted it.`;
/** Says what somebody else did, from the newest line about it. */
const changedBy = (line: string | undefined) => `${line ?? "This changed elsewhere"}. ${NOT_SAVED}`;
const isAbout = (kind: string, property: string) =>
  kind === property || (kind === "owner_left" && property === "owner");
const ownerLeft = `This person is no longer in the workspace. ${NOT_SAVED}`;

export function describeCompanyRefusal(
  error: unknown,
  input: ChangeCompanyInput,
  { activity, links }: Pick<Company, "activity" | "links">,
): string {
  const { property } = input;
  const code = codeOf(error);
  if (code === "not_found") {
    return gone("company");
  }
  if (code === "invalid" && property === "owner") {
    return ownerLeft;
  }
  if (code === "invalid" && property === "mainContact") {
    return `This contact is no longer at the company. ${NOT_SAVED}`;
  }
  if (code === "invalid" && property === "link") {
    return "This page is no longer there. The link was not added.";
  }
  if (code !== "changed_elsewhere") {
    return explain(error);
  }
  if (input.property === "link") {
    const { to } = input;
    const known = links.find(
      (link) => link.kind === "web" && to.kind === "web" && link.url === to.url,
    );
    return known
      ? `This address is already linked as “${known.title}”.`
      : "This changed elsewhere. The link was not added.";
  }
  const line = activity.findLast(({ kind }) => isAbout(kind, property));
  return changedBy(line && describeCompanyActivity(line));
}

export function describeContactRefusal(
  error: unknown,
  { property }: ChangeContactInput,
  { activity }: Pick<Contact, "activity">,
): string {
  const code = codeOf(error);
  if (code === "not_found") {
    return gone("contact");
  }
  if (code === "invalid" && property === "owner") {
    return ownerLeft;
  }
  if (code === "invalid" && property === "company") {
    return `This company is no longer there. ${NOT_SAVED}`;
  }
  if (code !== "changed_elsewhere") {
    return explain(error);
  }
  const line = activity.findLast(({ kind }) => isAbout(kind, property));
  return changedBy(line && describeContactActivity(line));
}

/** What an address in a list says, without the parts that all have. */
export const shortAddress = (url: string) =>
  url.replace(/^https?:\/\/(?:www\.)?/u, "").replace(/\/$/u, "");

/** Someone may leave out the https:// at the beginning. */
export const typedAddress = (text: string) => (text.trim() ? (addressFrom(text) ?? text) : null);

/** A company of which someone knows only this. */
export const newCompany = (
  known: Pick<CreateCompanyInput, "name"> & Partial<CreateCompanyInput>,
): CreateCompanyInput => ({
  id: crypto.randomUUID(),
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

const counted = (count: number, kind: CustomerKind) =>
  count === 0 ? [] : [count === 1 ? `1 ${kind}` : `${count} ${manyCustomers[kind]}`];
/** Such as “2 companies and 1 contact”, without those there are none of. */
export const countCustomers = (companies: number, contacts: number) =>
  [...counted(companies, "company"), ...counted(contacts, "contact")].join(" and ");

/** What someone who leaves should know about their customers, after what `describeLeaving` says. */
export function describeOwned(
  who: string,
  companies: Array<CompanySummary>,
  contacts: Array<ContactSummary>,
  userId: string,
) {
  const [companyCount, contactCount] = [
    customersIn("mine", companies, userId).length,
    customersIn("mine", contacts, userId).length,
  ];
  const total = companyCount + contactCount;
  return total === 0
    ? ""
    : ` ${who} the owner of ${countCustomers(companyCount, contactCount)}. ${total === 1 ? "It" : "They"} will have no owner.`;
}
