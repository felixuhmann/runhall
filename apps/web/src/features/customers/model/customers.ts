import {
  companyFilter,
  contactFilter,
  domainOfEmail,
  emailAddress,
  loggedKindName,
  nameOfDomain,
  relationshipName,
  salesKind,
} from "@company/shared";
import type {
  ChangeCompanyInput,
  ChangeContactInput,
  Company,
  CompanyActivity,
  CompanySummary,
  Contact,
  ContactActivity,
  ContactSummary,
  CreateCompanyInput,
  CustomerKind,
  CustomerOrder,
  DealSummary,
  FieldUse,
  LastContact,
  SalesKind,
  SalesRef,
} from "@company/shared";
import { parseAsString, parseAsStringLiteral, useQueryStates } from "nuqs";
import { listOf } from "@/features/issues/model/issues";
import { addressFrom } from "@/features/pages/model/pages";
import { fieldFilters, writeValue } from "@/features/sales-fields/model/fields";
import { explain } from "@/lib/api/explain";
import { codeOf } from "@/lib/api/refusal";
import { formatNames } from "@/lib/format/names";
import { formatDay } from "@/lib/format/time";

export const manyCustomers: Record<SalesKind, string> = {
  company: "companies",
  contact: "contacts",
  deal: "deals",
};
export const countRecords = (kind: SalesKind, count: number) =>
  `${count.toLocaleString("en")} ${count === 1 ? kind : manyCustomers[kind]}`;

/** What a question to delete a field or a choice says about the values that go with it. */
export function describeUses(kind: SalesKind, { count, inTrash }: Omit<FieldUse, "choiceId">) {
  const uses = `${countRecords(kind, count)} ${count === 1 ? "uses it and loses" : "use it and lose"} that value.`;
  const trashed = `${countRecords(kind, inTrash)} in Trash`;
  if (count === 0) {
    return inTrash === 0
      ? `No ${kind} uses it.`
      : `Only ${trashed} ${inTrash === 1 ? "uses it and loses" : "use it and lose"} that value.`;
  }
  return inTrash === 0 ? uses : `${uses} ${trashed} ${inTrash === 1 ? "loses" : "lose"} it too.`;
}

export const salesPath = (workspaceId: string) => `/w/${workspaceId}/sales`;
export const importPath = (workspaceId: string, importId: string) =>
  `${salesPath(workspaceId)}/imports/${importId}`;
export const renewalsPath = (workspaceId: string) => `${salesPath(workspaceId)}/renewals`;
export const reportsPath = (workspaceId: string) => `${salesPath(workspaceId)}/reports`;
export const salesTrashPath = (workspaceId: string) => `${salesPath(workspaceId)}/trash`;
export const customersPath = (workspaceId: string, kind: SalesKind, view: View = "all") =>
  `${salesPath(workspaceId)}/${manyCustomers[kind]}${view === "all" ? "" : `?view=${view}`}`;
export const newImportPath = (workspaceId: string, kind: SalesKind) =>
  `${customersPath(workspaceId, kind)}/import`;
export const customerPath = (workspaceId: string, { kind, id }: Pick<SalesRef, "kind" | "id">) =>
  `${customersPath(workspaceId, kind)}/${id}`;

export const views = ["all", "mine"] as const;
export type View = (typeof views)[number];
export const customerViewName: Record<SalesKind, Record<View, string>> = {
  deal: { all: "Deals", mine: "My deals" },
  company: { all: "Companies", mine: "My companies" },
  contact: { all: "Contacts", mine: "My contacts" },
};

export const customerOrderName: Record<CustomerOrder, string> = {
  name: "Name",
  lastContact: "Last contact",
};
const list = {
  view: parseAsStringLiteral(views).withDefault("all"),
  find: parseAsString.withDefault(""),
  /** The name, or the ID of a field. */
  order: parseAsString.withDefault("name"),
};
const { relationship, owner, label } = companyFilter.shape;
const companyAddress = {
  ...list,
  relationship: listOf(relationship.element),
  owner: listOf(owner.element),
  label: listOf(label.element),
  fields: fieldFilters,
};
const contactAddress = {
  ...list,
  owner: listOf(contactFilter.shape.owner.element),
  contact: listOf(contactFilter.shape.contact.element),
  fields: fieldFilters,
};
export const useCompanyAddress = () => useQueryStates(companyAddress);
export const useContactAddress = () => useQueryStates(contactAddress);
export const useCustomerView = () => useQueryStates({ view: list.view })[0].view;

/** Those of a view. `mine` are the ones that this person owns. */
export const customersIn = <Row extends Pick<CompanySummary, "owner">>(
  view: View,
  rows: Array<Row>,
  userId: string,
) => (view === "mine" ? rows.filter((row) => row.owner?.userId === userId) : rows);

/** Such as “set the phone number to …”. */
export const describeText = (
  what: string,
  { from, to }: { from: string | null; to: string | null },
) =>
  to === null
    ? `removed the ${what} ${from ?? ""}`
    : from === null
      ? `set the ${what} to ${to}`
      : `changed the ${what} from ${from} to ${to}`;

type Common = Extract<CompanyActivity, ContactActivity>;
export function describeCommon(line: Common, kind: SalesKind): string {
  const who = line.by.name;
  const them = kind === "contact" ? "them" : "it";
  switch (line.kind) {
    case "created":
      return `${who} added this ${kind}`;
    case "imported":
      return `${who} imported ${them} from ${line.file}`;
    case "merged":
      return `${who} merged ${line.name} into ${them}`;
    case "name":
      return `${who} renamed ${them} from “${line.from}” to “${line.to}”`;
    case "owner":
      return line.to
        ? line.from
          ? `${who} changed the owner from ${line.from.name} to ${line.to.name}`
          : `${who} made ${line.to.name} the owner`
        : `${who} removed the owner ${line.from?.name ?? ""}`;
    case "owner_left":
      return `${line.who.name} left the workspace, so this ${kind} has no owner`;
    case "field": {
      const { name, type } = line.field;
      const from = line.from === null ? "" : writeValue(type, line.from);
      if (line.to === null) {
        return `${who} cleared ${name}, which was ${from}`;
      }
      const to = writeValue(type, line.to);
      return line.from === null
        ? `${who} set ${name} to ${to}`
        : `${who} changed ${name} from ${from} to ${to}`;
    }
    case "trashed":
      return `${who} moved ${them} to Trash`;
    case "restored":
      return `${who} restored ${them} from Trash`;
  }
}

export const nameOf = (other: { name: string | null } | null, kind: CustomerKind) =>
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

const NO_CONTACT = "None yet";
/** Such as “Email, yesterday” or “Call, 18 Dec”. */
export function describeLastContact(last: LastContact | null, today: string): string {
  if (!last) {
    return NO_CONTACT;
  }
  const days = Math.round((Date.parse(today) - Date.parse(last.day)) / 86_400_000);
  const when = days === 0 ? "today" : days === 1 ? "yesterday" : formatDay(last.day);
  return `${loggedKindName[last.kind]}, ${when}`;
}

export const NOT_SAVED = "Your change was not saved.";
export const gone = (kind: SalesKind) => `Someone moved this ${kind} to Trash or deleted it.`;
/** Says what somebody else did, from the newest line about it. */
export const changedBy = (line: string | undefined) =>
  `${line ?? "This changed elsewhere"}. ${NOT_SAVED}`;
/** The newest change to what this one wanted to change. What people wrote and what happened elsewhere is none. */
export const lastChange = <Line extends { kind: string; field?: { id: string } }>(
  lines: Array<Line>,
  change: { property: string; fieldId?: string },
) =>
  lines.findLast(
    (line): line is Exclude<Line, { kind: "comment" | "logged" | "deal" | "update" }> =>
      line.kind === change.property
        ? line.field?.id === change.fieldId
        : line.kind === "owner_left" && change.property === "owner",
  );
export const fieldGone = `Someone deleted this field or choice. ${NOT_SAVED}`;
export const ownerLeft = `This person is no longer in the workspace. ${NOT_SAVED}`;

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
  if (code === "invalid" && property === "field") {
    return fieldGone;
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
  const line = lastChange(activity, input);
  return changedBy(line && describeCompanyActivity(line));
}

export function describeContactRefusal(
  error: unknown,
  input: ChangeContactInput,
  { activity }: Pick<Contact, "activity">,
): string {
  const { property } = input;
  const code = codeOf(error);
  if (code === "not_found") {
    return gone("contact");
  }
  if (code === "invalid" && property === "owner") {
    return ownerLeft;
  }
  if (code === "invalid" && property === "field") {
    return fieldGone;
  }
  if (code === "invalid" && property === "company") {
    return `This company is no longer there. ${NOT_SAVED}`;
  }
  if (code !== "changed_elsewhere") {
    return explain(error);
  }
  const line = lastChange(activity, input);
  return changedBy(line && describeContactActivity(line));
}

/** What an address in a list says, without the parts that all have. */
export const shortAddress = (url: string) =>
  url.replace(/^https?:\/\/(?:www\.)?/u, "").replace(/\/$/u, "");

/** Someone may leave out the https:// at the beginning. */
export const typedAddress = (text: string) => (text.trim() ? (addressFrom(text) ?? text) : null);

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

/** What there is of each kind. */
type SalesCount = Record<SalesKind, number>;
/** Such as “2 companies, 1 contact, and 3 deals”, without those there are none of. */
export const countCustomers = (counts: Partial<SalesCount>) =>
  formatNames(
    salesKind.options.flatMap((kind) => {
      const count = counts[kind] ?? 0;
      return count === 0 ? [] : [countRecords(kind, count)];
    }),
  );

/** What someone who leaves should know about their customers, after what `describeLeaving` says. */
export function describeOwned(
  who: string,
  {
    companies,
    contacts,
    deals,
  }: {
    companies: Array<CompanySummary>;
    contacts: Array<ContactSummary>;
    deals: Array<DealSummary>;
  },
  userId: string,
) {
  const counts: SalesCount = {
    company: customersIn("mine", companies, userId).length,
    contact: customersIn("mine", contacts, userId).length,
    // Won and lost ones keep the name of their owner.
    deal: customersIn(
      "mine",
      deals.filter(({ state }) => state === "open"),
      userId,
    ).length,
  };
  const total = counts.company + counts.contact + counts.deal;
  return total === 0
    ? ""
    : ` ${who} the owner of ${countCustomers(counts)}. ${total === 1 ? "It" : "They"} will have no owner.`;
}
