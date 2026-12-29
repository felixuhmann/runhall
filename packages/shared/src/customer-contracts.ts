import { z } from "zod";
import {
  activityLine as line,
  customerName,
  emailAddress,
  oneLine,
  projectName,
  salesRef,
  uuid as id,
  workPerson,
} from "./contracts.ts";
import { label } from "./issue-contracts.ts";
import { linkTarget, webUrl, workLink } from "./link-contracts.ts";
import { workHealth } from "./project-contracts.ts";
import {
  dealLine,
  followed,
  lastContact,
  loggedLine,
  writtenLines,
} from "./sales-activity-contracts.ts";
import { changeFieldInput, fieldActivity, fieldValues } from "./sales-field-contracts.ts";

export const relationship = z.enum(["prospect", "customer", "former_customer", "partner", "other"]);
export type Relationship = z.infer<typeof relationship>;
export const relationshipName: Record<Relationship, string> = {
  prospect: "Prospect",
  customer: "Customer",
  former_customer: "Former customer",
  partner: "Partner",
  other: "Other",
};

export const NO_OWNER = "No owner";
export const NO_COMPANY = "No company";

const name = oneLine("Enter a name.");
const website = webUrl.nullable();
const about = oneLine("Enter what the company does.").nullable();
const owner = id.nullable();
/** The client picks the ID, so that repeating the request makes no second one. */
export const createCompanyInput = z.object({
  id,
  name,
  website,
  /** One line. */
  about,
  relationship,
  ownerId: owner,
  labelIds: z.array(id),
});
export type CreateCompanyInput = z.infer<typeof createCompanyInput>;

/** `from` is the value the person saw. */
export const changeCompanyInput = z.discriminatedUnion("property", [
  z.object({ property: z.literal("name"), from: name, to: name }),
  z.object({ property: z.literal("website"), from: website, to: website }),
  z.object({ property: z.literal("about"), from: about, to: about }),
  z.object({ property: z.literal("relationship"), from: relationship, to: relationship }),
  z.object({ property: z.literal("owner"), from: owner, to: owner }),
  z.object({ property: z.literal("mainContact"), from: id.nullable(), to: id.nullable() }),
  /** Says only what should be, so doing it twice changes nothing the second time. */
  z.object({ property: z.literal("label"), labelId: id, isOn: z.boolean() }),
  z.object({ property: z.literal("link"), to: linkTarget }),
  z.object({ property: z.literal("unlink"), id }),
  changeFieldInput,
]);
export type ChangeCompanyInput = z.infer<typeof changeCompanyInput>;

export const EMAIL_LIMIT = 10;
const role = oneLine("Enter a role.").nullable();
const phone = oneLine("Enter a phone number.").max(40, "Use 40 characters or fewer.").nullable();
const link = webUrl.nullable();
/** Where a new contact works. A new company gets its domain from the first address. */
const newContactCompany = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("none") }),
  z.object({ kind: z.literal("known"), id }),
  z.object({ kind: z.literal("new"), id, name }),
]);
/** The client picks the ID, so that repeating the request makes no second one. */
export const createContactInput = z.object({
  id,
  name,
  role,
  company: newContactCompany,
  /** The first one is the one to write to. */
  emails: z
    .array(emailAddress)
    .max(EMAIL_LIMIT, `Use ${EMAIL_LIMIT} addresses or fewer.`)
    .overwrite((addresses) => [...new Set(addresses)]),
  phone,
  /** Such as a profile at LinkedIn. */
  link,
  ownerId: owner,
  doNotContact: z.boolean(),
});
export type CreateContactInput = z.infer<typeof createContactInput>;

/** `from` is the value the person saw. */
export const changeContactInput = z.discriminatedUnion("property", [
  z.object({ property: z.literal("name"), from: name, to: name }),
  z.object({ property: z.literal("role"), from: role, to: role }),
  z.object({ property: z.literal("company"), from: id.nullable(), to: id.nullable() }),
  z.object({ property: z.literal("phone"), from: phone, to: phone }),
  z.object({ property: z.literal("link"), from: link, to: link }),
  z.object({ property: z.literal("owner"), from: owner, to: owner }),
  z.object({ property: z.literal("doNotContact"), from: z.boolean(), to: z.boolean() }),
  /** From null adds an address, and to null removes it. Leaves all others alone. */
  z.object({
    property: z.literal("email"),
    from: emailAddress.nullable(),
    to: emailAddress.nullable(),
  }),
  changeFieldInput,
]);
export type ChangeContactInput = z.infer<typeof changeContactInput>;

export const companySummary = customerName.extend({
  website: z.string().nullable(),
  /** That of the website, or that of the first address of a contact. */
  domain: z.string().nullable(),
  about: z.string().nullable(),
  relationship,
  owner: workPerson.nullable(),
  /** By name. */
  labels: z.array(label),
  mainContact: customerName.nullable(),
  contactCount: z.int(),
  dealCount: z.int(),
  /** Also of its deals, without those in Trash. */
  lastContact: lastContact.nullable(),
  fields: fieldValues,
});
export type CompanySummary = z.infer<typeof companySummary>;
export const contactSummary = customerName.extend({
  role: z.string().nullable(),
  /** Null also while the company is in Trash. */
  company: customerName.nullable(),
  /** The first one is the one to write to. */
  emails: z.array(z.string()),
  phone: z.string().nullable(),
  link: z.string().nullable(),
  owner: workPerson.nullable(),
  doNotContact: z.boolean(),
  lastContact: lastContact.nullable(),
  fields: fieldValues,
});
export type ContactSummary = z.infer<typeof contactSummary>;

/** Null once the other one was deleted. Its name is that of today. */
const named = customerName.extend({ name: z.string().nullable() }).nullable();
const text = { from: z.string().nullable(), to: z.string().nullable() };
const person = { from: workPerson.nullable(), to: workPerson.nullable() };
const plain = [
  line.extend({ kind: z.literal("created") }),
  /** Made or filled from this file. */
  line.extend({ kind: z.literal("imported"), file: z.string() }),
  line.extend({ kind: z.literal("name"), from: z.string(), to: z.string() }),
  line.extend({ kind: z.literal("owner"), ...person }),
  /** `who` owned it and left the workspace. */
  line.extend({ kind: z.literal("owner_left"), who: workPerson }),
  fieldActivity,
  line.extend({ kind: z.literal("trashed") }),
  line.extend({ kind: z.literal("restored") }),
] as const;
/** Another one became part of this one. `name` is the one that is gone. */
const merged = line.extend({ kind: z.literal("merged"), name: z.string() });
export const companyActivity = z.discriminatedUnion("kind", [
  ...plain,
  line.extend({ kind: z.literal("website"), ...text }),
  line.extend({ kind: z.literal("about"), ...text }),
  line.extend({ kind: z.literal("relationship"), from: relationship, to: relationship }),
  line.extend({ kind: z.literal("mainContact"), from: named, to: named }),
  /** With the name it had then. */
  line.extend({ kind: z.literal("label"), label, added: z.boolean() }),
  merged,
]);
export type CompanyActivity = z.infer<typeof companyActivity>;
export const contactActivity = z.discriminatedUnion("kind", [
  ...plain,
  line.extend({ kind: z.literal("role"), ...text }),
  line.extend({ kind: z.literal("company"), from: named, to: named }),
  line.extend({ kind: z.literal("phone"), ...text }),
  line.extend({ kind: z.literal("link"), ...text }),
  line.extend({ kind: z.literal("email"), ...text }),
  line.extend({ kind: z.literal("doNotContact"), from: z.boolean(), to: z.boolean() }),
  merged,
]);
export type ContactActivity = z.infer<typeof contactActivity>;

/** What happened to a company and its deals, what was written about them, and how its projects go. */
export const companyLine = z.discriminatedUnion("kind", [
  ...companyActivity.options,
  ...writtenLines,
  line.extend({ kind: z.literal("deal"), deal: customerName, line: dealLine }),
  line.extend({
    kind: z.literal("update"),
    project: projectName,
    health: workHealth,
    body: z.string(),
  }),
]);
export type CompanyLine = z.infer<typeof companyLine>;
/** What happened to a contact, and the calls, meetings and emails in which they took part. */
export const contactLine = z.discriminatedUnion("kind", [
  ...contactActivity.options,
  loggedLine.extend({ about: salesRef }),
]);
export type ContactLine = z.infer<typeof contactLine>;

export const company = companySummary.extend({
  /** By name. */
  contacts: z.array(contactSummary),
  /** Without pages that the caller cannot open. */
  links: z.array(workLink),
  /** The oldest first. A call, meeting or email stands at its day. */
  activity: z.array(companyLine),
  ...followed,
});
export type Company = z.infer<typeof company>;
export const contact = contactSummary.extend({
  isMain: z.boolean(),
  activity: z.array(contactLine),
});
export type Contact = z.infer<typeof contact>;

export const trashedCustomer = salesRef.extend({
  /** The company that took this contact or deal along, and brings it back. */
  withCompany: customerName.nullable(),
  daysLeft: z.int(),
});
export type TrashedCustomer = z.infer<typeof trashedCustomer>;
