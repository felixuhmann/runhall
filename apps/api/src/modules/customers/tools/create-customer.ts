import { randomUUID } from "node:crypto";
import {
  NO_COMPANY,
  NO_OWNER,
  createCompanyInput,
  createContactInput,
  customerKind,
  domainOfEmails,
  nameOfDomain,
  relationship,
  relationshipName,
} from "@company/shared";
import { z } from "zod";
import type { WorkspaceRecords } from "../../../database/records.ts";
import { labelsCalled } from "../../issues/filter-by-name.rules.ts";
import { namedIds, valuesCalled } from "../../sales-fields/by-name.rules.ts";
import type { NamedValue } from "../../sales-fields/by-name.rules.ts";
import { givenValues } from "../../sales-fields/sales-fields.schemas.ts";
import { SET_FIELDS, valueInWords } from "../../sales-fields/sales-fields.text.ts";
import { memberCalled } from "../../tools/people.ts";
import { prepared, refused, saved, signerOf } from "../../tools/plan.ts";
import { writes } from "../../tools/tool.ts";
import type { Approvable, Call } from "../../tools/tool.ts";
import { listOf, problemsIn, NOT_FOUND } from "../../tools/wording.text.ts";
import { noCustomerCalled } from "../by-name.rules.ts";
import { addCompany, checkCompany } from "../companies.service.ts";
import { addContact, checkContact } from "../contacts.service.ts";
import { text } from "../customers.schemas.ts";
import type { Fields } from "../customers.text.ts";
import { whyNot } from "../customers.text.ts";

const input = z.object({
  kind: customerKind,
  name: z.string(),
  owner: text.optional(),
  website: text.optional(),
  about: text.optional(),
  relationship: relationship.optional(),
  labels: z.array(z.string()).optional(),
  role: text.optional(),
  company: text.optional(),
  emails: z.array(z.string()).optional(),
  phone: text.optional(),
  link: text.optional(),
  doNotContact: z.boolean().optional(),
  fields: givenValues.optional(),
});
type New = z.output<typeof input>;
const OF_COMPANIES = ["website", "about", "relationship", "labels"] as const;
const OF_CONTACTS = ["role", "company", "emails", "phone", "link", "doNotContact"] as const;

/** Only what is set, because most of it is not. */
const filled = (fields: Array<[string, string | null | undefined]>): Fields =>
  fields.flatMap(([name, value]) => (value ? [{ name, value }] : []));
const said = (values: Array<NamedValue>) =>
  values.map((it): [string, string | null] => [it.field.name, valueInWords(it)]);
/** Of a new one, so it says nothing of its own. */
async function setValues({ fields }: WorkspaceRecords, id: string, values: Array<NamedValue>) {
  for (const { field, value } of values) {
    await fields.set(id, field, value);
  }
}
const EVERYONE = { name: "Readers", value: "Everyone in the workspace" };

async function planCompany(
  call: Call,
  given: New,
  owner: { userId: string; name: string } | null,
  values: Array<NamedValue>,
): Promise<Approvable | string> {
  const { records } = call;
  const labels = labelsCalled(await records.labels.all(), given.labels ?? []);
  if (typeof labels === "string") {
    return refused(labels);
  }
  const { data, error } = createCompanyInput.safeParse({
    id: randomUUID(),
    name: given.name,
    website: given.website ?? null,
    about: given.about ?? null,
    relationship: given.relationship ?? "prospect",
    ownerId: owner?.userId ?? null,
    labelIds: labels.map(({ id }) => id),
  });
  if (error) {
    return refused(problemsIn(error));
  }
  try {
    await checkCompany(records, data);
  } catch (error_) {
    return refused(whyNot(error_, NOT_FOUND));
  }
  return {
    title: `Create the company “${data.name}”`,
    content: {
      kind: "fields",
      fields: [
        ...filled([
          ["Relationship", relationshipName[data.relationship]],
          ["Website", data.website],
          ["About", data.about],
          ["Owner", owner?.name ?? NO_OWNER],
          ["Labels", listOf(labels.map(({ name }) => name))],
          ...said(values),
        ]),
        EVERYONE,
      ],
    },
    plan: {
      ids: [...(owner ? [owner.userId] : []), ...data.labelIds, ...values.flatMap(namedIds)],
    },
    run: async () => {
      await addCompany(records, signerOf(call), data);
      await setValues(records, data.id, values);
      const { id, name } = data;
      return saved({
        text: `Created the company “${name}”.`,
        customer: { kind: "company", id, name },
      });
    },
  };
}

/** Where a new contact works: at the company named, or else at that of its address. */
function companyFor({ company, emails = [] }: New) {
  if (typeof company === "string") {
    return { kind: "known", id: company.trim() };
  }
  const domain = company === null ? null : domainOfEmails(emails);
  return domain ? { kind: "new", id: randomUUID(), name: nameOfDomain(domain) } : { kind: "none" };
}

async function planContact(
  call: Call,
  given: New,
  owner: { userId: string; name: string } | null,
  values: Array<NamedValue>,
): Promise<Approvable | string> {
  const { records } = call;
  const { data, error } = createContactInput.safeParse({
    id: randomUUID(),
    name: given.name,
    role: given.role ?? null,
    company: companyFor(given),
    emails: given.emails ?? [],
    phone: given.phone ?? null,
    link: given.link ?? null,
    ownerId: owner?.userId ?? null,
    doNotContact: given.doNotContact ?? false,
  });
  if (error) {
    return refused(problemsIn(error));
  }
  let company: Awaited<ReturnType<typeof checkContact>>;
  try {
    company = await checkContact(records, data);
  } catch (error_) {
    return refused(whyNot(error_, noCustomerCalled(given.company ?? "", "company")));
  }
  return {
    title: `Create the contact “${data.name}”`,
    content: {
      kind: "fields",
      fields: [
        ...filled([
          ["Role", data.role],
          [company?.isNew ? "New company" : "Company", company?.name ?? NO_COMPANY],
          ["Email", data.emails.join(", ")],
          ["Phone", data.phone],
          ["Link", data.link],
          ["Owner", owner?.name ?? NO_OWNER],
          ["Do not contact", data.doNotContact ? "Yes" : null],
          ...said(values),
        ]),
        EVERYONE,
      ],
    },
    // A new company has another ID each time, and its name is on the card.
    plan: {
      ids: [
        ...(owner ? [owner.userId] : []),
        ...(company && !company.isNew ? [company.id] : []),
        ...values.flatMap(namedIds),
      ],
    },
    run: async () => {
      await addContact(records, signerOf(call), data);
      await setValues(records, data.id, values);
      const { id, name } = data;
      const at = company ? ` at ${company.isNew ? "the new company " : ""}“${company.name}”` : "";
      return saved({
        text: `Created the contact “${name}”${at}.`,
        customer: { kind: "contact", id, name },
      });
    },
  };
}

async function planNew(call: Call, given: New): Promise<Approvable | string> {
  const isCompany = given.kind === "company";
  const wrong = (isCompany ? OF_CONTACTS : OF_COMPANIES).filter((key) => given[key] !== undefined);
  if (wrong.length > 0) {
    return refused(`A ${given.kind} has no ${listOf(wrong)}.`);
  }
  const owner = given.owner ? await memberCalled(call, given.owner) : null;
  if (typeof owner === "string") {
    return refused(owner);
  }
  const values = valuesCalled(await call.records.fields.all(), given.kind, given.fields ?? []);
  if (typeof values === "string") {
    return refused(values);
  }
  return isCompany
    ? planCompany(call, given, owner, values)
    : planContact(call, given, owner, values);
}

export const createCustomer = writes({
  setting: {
    title: "Create companies and contacts",
    about: "Adds them under its own name.",
  },
  description: `Creates a company or a contact under your name. Everyone in the workspace and every agent can read it, also when you work in an Only me thread, so leave out what only the person you work for should know. Look with find_customers first: an address belongs to one contact, and a domain to one company. owner is the name of a member. A company can have a website with https://, one line about it, a relationship, which is prospect unless you say otherwise, and labels by name. A contact can have a role, emails with the one to write to first, phone, link, such as a profile, and doNotContact. company is the ID of where they work. Without it, the domain of the first address finds the company or makes a new one, except at mail providers. null is no company. ${SET_FIELDS}`,
  input,
  // Nobody adds the same address or domain, and nobody leaves while they become the owner.
  exclusive: () => true,
  ...prepared(planNew),
});
