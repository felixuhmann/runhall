import { loggedKindName, relationshipName } from "@company/shared";
import type {
  ChangeCompanyInput,
  ChangeContactInput,
  Company,
  CompanyActivity,
  CompanySummary,
  Contact,
  ContactActivity,
  ContactSummary,
  DealSummary,
  FieldUse,
  LastContact,
  SalesKind,
} from "@company/shared";
import { explain } from "@/lib/api/explain";
import { codeOf } from "@/lib/api/refusal";
import { formatDay } from "@/lib/format/time";
import { customersIn } from "./address.ts";
import {
  describeText,
  nameOfCustomer,
  describeCommon,
  gone,
  ownerLeft,
  fieldGone,
  NOT_SAVED,
  lastChange,
  changedBy,
} from "./changes.ts";
import { countRecords, countCustomers } from "./names.ts";
import type { SalesCount } from "./names.ts";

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

function verbOf({ from, to }: { from: string | null; to: string | null }) {
  if (to === null) {
    return "removed";
  }
  return from === null ? "wrote" : "changed";
}

export function describeCompanyActivity(line: CompanyActivity): string {
  const who = line.by.name;
  switch (line.kind) {
    case "website":
      return `${who} ${describeText("website", line)}`;
    case "about":
      return `${who} ${verbOf(line)} what it does`;
    case "relationship":
      return `${who} moved it from ${relationshipName[line.from]} to ${relationshipName[line.to]}`;
    case "mainContact":
      return line.to
        ? `${who} made ${nameOfCustomer(line.to, "contact")} the main contact`
        : `${who} removed ${nameOfCustomer(line.from, "contact")} as the main contact`;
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
        ? `${who} moved them to ${nameOfCustomer(line.to, "company")}`
        : `${who} took them out of ${nameOfCustomer(line.from, "company")}`;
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
  const when = ["today", "yesterday"][days] ?? formatDay(last.day);
  return `${loggedKindName[last.kind]}, ${when}`;
}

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
