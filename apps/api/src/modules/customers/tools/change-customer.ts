import { randomUUID } from "node:crypto";
import {
  EMAIL_LIMIT,
  NO_COMPANY,
  NO_OWNER,
  SEARCH_LIMIT,
  byField,
  changeCompanyInput,
  changeContactInput,
  companyHasWords,
  companyMatches,
  contactHasWords,
  contactMatches,
  byId,
  createCompanyInput,
  createContactInput,
  customerKind,
  customerOf,
  customersInOrder,
  domainOfEmail,
  domainOfEmails,
  fieldValue,
  healthName,
  isOpen,
  issueKey,
  nameOfDomain,
  relationship,
  relationshipName,
  uuid,
} from "@company/shared";
import type {
  CompanyActivity,
  CompanyLine,
  CompanySummary,
  ContactActivity,
  ContactSummary,
  Currency,
  CustomerKind,
  FieldChange,
  RequestContent,
  IssueSummary,
  SalesField,
  SalesKind,
} from "@company/shared";
import { z } from "zod";
import type { Signer } from "../../../database/actors.ts";
import { enterAs } from "../../../database/gate.ts";
import type { WorkspaceRecords } from "../../../database/records.ts";
import { isProblem } from "../../../platform/problem.ts";
import { aboutDeals, dealForModel, inOneLine, inWords } from "../../deals/tools/change-deal.ts";
import {
  ended,
  filterOfLabels,
  filterOfPeople,
  labelsCalled,
  listOf,
  noCustomerCalled,
} from "../../issues/filter-by-name.rules.ts";
import { allIssues } from "../../issues/issues.service.ts";
import { problemsIn } from "../../pages/agent-pages.service.ts";
import { projectForModel } from "../../projects/tools/change-project.ts";
import { memberCalled } from "../../runs/tools/ask-person.ts";
import { newestOf, toldOf } from "../../sales-activity/sales-activity.text.ts";
import type { ToldLine } from "../../sales-activity/sales-activity.text.ts";
import {
  FIND_FIELDS,
  OWN_FIELDS,
  SET_FIELDS,
  describeFields,
  describeValues,
  fieldCalled,
  fieldInWords,
  filtersCalled,
  givenValues,
  namedIds,
  valueInWords,
  valuesCalled,
} from "../../sales-fields/by-name.rules.ts";
import type { NamedValue } from "../../sales-fields/by-name.rules.ts";
import { LINKED_ALREADY, linkFields } from "../../tools/links.ts";
import { NOT_FOUND } from "../../tools/results.text.ts";
import { prepared, reads, writes } from "../../tools/tool.ts";
import type { Approvable, Call, Outcome, RunContext } from "../../tools/tool.ts";
import type { CompanyRow, ContactRow } from "../activity.rules.ts";
import {
  activityOfCompany,
  activityOfContact,
  addCompany,
  addContact,
  checkCompany,
  checkContact,
  planCompanyChange,
  planContactChange,
  saveCompanyChange,
  saveContactChange,
} from "../customers.service.ts";
import type { CompanyPlan, ContactPlan } from "../customers.service.ts";
import { findCustomersTool, readCustomerTool } from "../customers.text.ts";
import type { ChangedCustomer, FoundCustomer } from "../customers.text.ts";

const signerOf = ({ agentId, run }: Call): Signer => ({ id: agentId, runId: run.id });
const refused = (why: string) => `${why} Nothing was saved.`;
const saved = (output: ChangedCustomer): Outcome => ({ output, isDone: true });
type Fields = Extract<RequestContent, { kind: "fields" }>["fields"];

/** `own` are the fields of companies. */
const companyForModel = (
  {
    id,
    name,
    website,
    domain,
    about,
    relationship: now,
    owner,
    labels,
    mainContact,
    contactCount,
    dealCount,
    lastContact,
    fields,
  }: CompanySummary,
  own: Array<SalesField>,
) => ({
  kind: "company" as const,
  id,
  name,
  website,
  domain,
  about,
  relationship: now,
  owner: owner?.name ?? null,
  labels: labels.map((label) => label.name),
  mainContact,
  contactCount,
  dealCount,
  lastContact,
  fields: describeValues(fields, own),
});
/** `own` are the fields of contacts. */
const contactForModel = (
  {
    id,
    name,
    role,
    company,
    emails,
    phone,
    link,
    owner,
    doNotContact,
    lastContact,
    fields,
  }: ContactSummary,
  own: Array<SalesField>,
) => ({
  kind: "contact" as const,
  id,
  name,
  role,
  company,
  emails,
  phone,
  link,
  owner: owner?.name ?? null,
  doNotContact,
  lastContact,
  fields: describeValues(fields, own),
});

/** The company or the contact with this ID, also of one that was merged into it, or why there is none. */
export async function withId<Row extends { trashedAt: Date | null }>(
  records: { now: (id: string) => Promise<Row | undefined> },
  kind: CustomerKind,
  given: string,
): Promise<Row | string> {
  const { data: id } = uuid.safeParse(given.trim());
  const row = id && (await records.now(id));
  return row && !row.trashedAt ? row : noCustomerCalled(given, kind);
}

/** Why something cannot be saved. Whoever has a domain or an address is named, to go on with. */
function whyNot(error: unknown, otherwise: string): string {
  if (!isProblem(error)) {
    throw error;
  }
  const { known } = error;
  if (!known) {
    return otherwise;
  }
  const what = known.kind === "company" ? "domain" : "email address";
  const { kind, name, id, isTrashed } = known;
  return `The ${kind} “${name}” (${id}) has this ${what} already.${isTrashed ? " It is in Trash. Bring it back with restore instead." : " Use that one."}`;
}

const answer = (found: Array<FoundCustomer>, own: Array<SalesField>) => ({
  total: found.length,
  ownFields: describeFields(own),
  customers: found.slice(0, SEARCH_LIMIT),
});
/** The same filter and order as in the tables of people. They come before the limit. */
function findCustomers(
  { runtime, reader, job: { workspaceId } }: RunContext,
  { kind, words = "", order = "name", ...given }: z.output<typeof findCustomersTool.input>,
): Promise<z.output<typeof findCustomersTool.output> | string> {
  return enterAs(runtime.database, workspaceId, reader, async ({ records }) => {
    const me = "userId" in reader ? reader.userId : reader.privateTo;
    const people = (await records.members()).map(({ userId, user }) => ({
      userId,
      name: user.name,
    }));
    const owner = filterOfPeople(given.owner ?? [], people, me);
    if (typeof owner === "string") {
      return owner;
    }
    const own = (await records.fields.all()).filter((field) => field.kind === kind);
    const fields = filtersCalled(own, kind, given.fields ?? []);
    if (typeof fields === "string") {
      return fields;
    }
    const field = given.orderField === undefined ? null : fieldCalled(own, kind, given.orderField);
    if (typeof field === "string") {
      return field;
    }
    // Without a field they stay in the order of their names.
    const compare = field ? byField(field) : () => 0;
    if (kind === "contact") {
      if (given.relationship || given.label) {
        return "Only companies have relationship and label. Leave them out, or look for companies.";
      }
      const contact =
        given.doNotContact === undefined
          ? []
          : [given.doNotContact ? ("never" as const) : ("allowed" as const)];
      return answer(
        customersInOrder(await records.contacts.live(), order)
          .filter((row) => contactMatches(row, { owner, contact, fields }, me))
          .filter((row) => contactHasWords(row, words, own))
          .toSorted(compare)
          .map((row) => contactForModel(row, own)),
        own,
      );
    }
    if (given.doNotContact !== undefined) {
      return "Only contacts have doNotContact. Leave it out, or look for contacts.";
    }
    const label = filterOfLabels(given.label ?? [], await records.labels.all());
    if (typeof label === "string") {
      return label;
    }
    // An address says which company it belongs to, also when nobody has it yet.
    const wanted = words.replaceAll(/\S+@\S+/gu, (address) => domainOfEmail(address) ?? address);
    const filter = { owner, label, relationship: given.relationship ?? [], fields };
    return answer(
      customersInOrder(await records.companies.live(), order)
        .filter((row) => companyMatches(row, filter, me))
        .filter((row) => companyHasWords(row, wanted, own))
        .toSorted(compare)
        .map((row) => companyForModel(row, own)),
      own,
    );
  });
}

const text = z.string().nullable();
const createInput = z.object({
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
type New = z.output<typeof createInput>;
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

const changeInput = z.object({
  kind: customerKind,
  id: z.string(),
  change: z.discriminatedUnion("property", [
    z.object({
      property: z.enum([
        "name",
        "owner",
        "website",
        "about",
        "mainContact",
        "role",
        "company",
        "phone",
        "link",
      ]),
      to: text,
    }),
    z.object({ property: z.literal("relationship"), to: relationship }),
    z.object({ property: z.literal("label"), name: z.string(), isOn: z.boolean() }),
    z.object({ property: z.literal("page"), pageId: z.string() }),
    z.object({ property: z.literal("web"), url: z.string(), title: z.string() }),
    z.object({ property: z.literal("unlink"), id: z.string() }),
    z.object({
      property: z.literal("email"),
      from: text.optional(),
      to: text.optional(),
    }),
    z.object({ property: z.literal("doNotContact"), to: z.boolean() }),
    z.object({ property: z.literal("field"), name: z.string(), to: fieldValue.nullable() }),
  ]),
});
type Given = z.output<typeof changeInput>["change"];
const ofCompanies = new Set<Given["property"]>([
  "website",
  "about",
  "mainContact",
  "relationship",
  "label",
  "page",
  "web",
  "unlink",
]);
const ofContacts = new Set<Given["property"]>([
  "role",
  "company",
  "phone",
  "link",
  "email",
  "doNotContact",
]);

/** Whom and what the call names by name. */
interface Meant {
  ownerId: string | null;
  value: NamedValue | null;
}
const ofField = ({ fields }: CompanyRow | ContactRow, { field: { id }, value }: NamedValue) => ({
  property: "field",
  fieldId: id,
  from: fields[id] ?? null,
  to: value,
});
/** The change with the values of now as what the agent saw. It holds the workspace alone. */
function ofCompany(
  row: CompanyRow,
  given: Given,
  { ownerId, labelId, value }: Meant & { labelId: string | null },
) {
  switch (given.property) {
    case "field":
      return value && ofField(row, value);
    case "name":
    case "website":
    case "about":
    case "relationship":
      return { ...given, from: row[given.property] };
    case "owner":
      return { ...given, from: row.owner?.userId ?? null, to: ownerId };
    case "mainContact":
      return { ...given, from: row.mainContact?.id ?? null };
    case "label":
      return { ...given, labelId };
    case "page":
      return { property: "link", to: { kind: "page", pageId: given.pageId } };
    case "web":
      return { property: "link", to: { kind: "web", url: given.url, title: given.title } };
    default:
      return given;
  }
}
function ofContact(row: ContactRow, given: Given, { ownerId, value }: Meant) {
  switch (given.property) {
    case "field":
      return value && ofField(row, value);
    case "name":
    case "role":
    case "phone":
    case "link":
    case "doNotContact":
      return { ...given, from: row[given.property] };
    case "owner":
      return { ...given, from: row.owner?.userId ?? null, to: ownerId };
    case "company":
      return { ...given, from: row.company?.id ?? null };
    case "email":
      return { ...given, from: given.from ?? null, to: given.to ?? null };
    default:
      return given;
  }
}

const PROPERTY = {
  name: "Name",
  website: "Website",
  about: "About",
  relationship: "Relationship",
  owner: "Owner",
  mainContact: "Main contact",
  role: "Role",
  company: "Company",
  phone: "Phone",
  link: "Link",
  email: "Email",
  doNotContact: "Do not contact",
};
const say = (value: string | boolean | null) =>
  value === null ? "None" : typeof value === "boolean" ? (value ? "Yes" : "No") : value;
const line = (name: string, from: string | boolean | null, to: string | boolean | null) => [
  { name, value: `${say(from)} → ${say(to)}` },
];
const fieldLine = ({ field, from, to }: FieldChange) => {
  const shown = (value: typeof from) => (value === null ? null : fieldInWords(value));
  return line(field.name, shown(from), shown(to));
};
/** What a card says about a change. `names` are those of the people and customers in it, by ID. */
function fieldsOf(
  events: CompanyPlan["events"] | ContactPlan["events"],
  names: ReadonlyMap<string, string>,
): Fields {
  const named = (id: string | null) => (id === null ? null : (names.get(id) ?? id));
  return events.flatMap(({ kind, detail }) => {
    switch (kind) {
      case "label":
        return [
          { name: detail.added ? "Adds the label" : "Removes the label", value: detail.label.name },
        ];
      case "relationship":
        return line(PROPERTY[kind], relationshipName[detail.from], relationshipName[detail.to]);
      case "owner":
      case "mainContact":
      case "company":
        return line(PROPERTY[kind], named(detail.from), named(detail.to));
      case "field":
        return fieldLine(detail);
      case "created":
      case "imported":
      case "merged":
      case "trashed":
      case "restored":
      case "owner_left":
        return [];
      default:
        return line(PROPERTY[kind], detail.from, detail.to);
    }
  });
}

const called = (other: { name: string | null } | null) => other && (other.name ?? "deleted");

/** What happened to a company or a contact, as its activity says it. */
function sayChange(change: CompanyActivity | ContactActivity): string {
  switch (change.kind) {
    case "created":
      return "Created";
    case "imported":
      return `Imported from ${change.file}`;
    case "merged":
      return `${change.name} was merged into it`;
    case "trashed":
      return "Moved to Trash";
    case "restored":
      return "Restored";
    case "owner_left":
      return `Owner ${change.who.name} left the workspace`;
    case "label":
      return `${change.added ? "Adds" : "Removes"} the label ${change.label.name}`;
    case "owner":
    case "mainContact":
    case "company":
      return line(PROPERTY[change.kind], called(change.from), called(change.to))
        .map(inOneLine)
        .join("");
    case "relationship":
      return line(PROPERTY[change.kind], relationshipName[change.from], relationshipName[change.to])
        .map(inOneLine)
        .join("");
    case "field":
      return fieldLine(change).map(inOneLine).join("");
    default:
      return line(PROPERTY[change.kind], change.from, change.to).map(inOneLine).join("");
  }
}
function toldOfCompany(it: CompanyLine, currencyNow: Currency): Array<ToldLine> {
  if (it.kind === "deal") {
    return toldOf(it.line, (change) => inOneLine(inWords(change, currencyNow)), {
      kind: "deal",
      ...it.deal,
    });
  }
  if (it.kind === "update") {
    const { at, by, project, health, body } = it;
    const what = `Update of the project ${project.name}, ${healthName[health]}`;
    return [{ at, by: by.name, what, text: body }];
  }
  return toldOf(it, sayChange);
}

type Member = { userId: string; name: string } | null;
/** What a plan becomes for whoever decides, and what the agent hears then. */
const approvable = (
  { kind, id, name }: ChangedCustomer["customer"],
  fields: Fields,
  ids: Array<string>,
  { next, save }: { next: string; save: () => Promise<void> },
): Approvable => ({
  title: `Change the ${kind} “${name}”`,
  content: { kind: "fields", fields },
  // The call names everything else by its ID.
  plan: { ids },
  run: async () => {
    await save();
    const what = fields.map((field) => `${field.name.toLowerCase()} ${field.value}`).join(", ");
    return saved({
      text: ended(`Changed the ${kind} “${name}”: ${what}`),
      customer: { kind, id, name: next },
    });
  },
});
const ownersOf = (now: Member, next: Member) => [now, next].flatMap((it) => (it ? [it] : []));
const isSo = (name: string) => `“${name}” is already so. Nothing was changed.`;

async function planCompanyPart(
  call: Call,
  given: string,
  change: Given,
  owner: Member,
  value: NamedValue | null,
): Promise<Approvable | string> {
  const { records } = call;
  const row = await withId(records.companies, "company", given);
  if (typeof row === "string") {
    return refused(row);
  }
  const labels =
    change.property === "label" ? labelsCalled(await records.labels.all(), [change.name]) : [];
  if (typeof labels === "string") {
    return refused(labels);
  }
  const labelIds = labels.map(({ id }) => id);
  const { data: input, error } = changeCompanyInput.safeParse(
    ofCompany(row, change, {
      ownerId: owner?.userId ?? null,
      labelId: labelIds[0] ?? null,
      value,
    }),
  );
  if (error) {
    return refused(problemsIn(error));
  }
  let plan: CompanyPlan | null;
  try {
    plan = await planCompanyChange(records, row, input);
  } catch (error_) {
    return refused(
      whyNot(
        error_,
        input.property === "mainContact"
          ? "Only a contact of this company can be its main contact. Read the company again."
          : input.property === "link" && input.to.kind === "web"
            ? LINKED_ALREADY
            : NOT_FOUND,
      ),
    );
  }
  if (!plan) {
    return isSo(row.name);
  }
  const { values, events, part } = plan;
  const owners = ownersOf(row.owner, change.property === "owner" ? owner : null);
  const names = new Map([
    ...(await records.contacts.ofCompany(row.id)).map(({ id, name }) => [id, name] as const),
    ...owners.map(({ userId, name }) => [userId, name] as const),
  ]);
  const { domain = row.domain, name: next = row.name } = values;
  const fields = [
    ...fieldsOf(events, names),
    ...(domain === row.domain
      ? []
      : [{ name: "Domain", value: `${row.domain ?? "None"} → ${domain ?? "None"}` }]),
    ...(part && part.property !== "label"
      ? linkFields(part, await records.companies.links(row.id))
      : []),
  ];
  const ids = [
    ...(change.property === "owner" ? owners.map((it) => it.userId) : []),
    ...labelIds,
    ...(value ? namedIds(value) : []),
  ];
  return approvable({ kind: "company", id: row.id, name: row.name }, fields, ids, {
    next,
    save: () => saveCompanyChange(records, signerOf(call), plan),
  });
}

async function planContactPart(
  call: Call,
  given: string,
  change: Given,
  owner: Member,
  value: NamedValue | null,
): Promise<Approvable | string> {
  const { records } = call;
  const row = await withId(records.contacts, "contact", given);
  if (typeof row === "string") {
    return refused(row);
  }
  const { data: input, error } = changeContactInput.safeParse(
    ofContact(row, change, { ownerId: owner?.userId ?? null, value }),
  );
  if (error) {
    return refused(problemsIn(error));
  }
  let plan: ContactPlan | null;
  try {
    plan = await planContactChange(records, row, input);
  } catch (error_) {
    return refused(
      whyNot(
        error_,
        input.property === "company"
          ? noCustomerCalled(input.to ?? "", "company")
          : isProblem(error_) && error_.code === "changed_elsewhere"
            ? "This contact has no such address. Read the contact again."
            : `A contact has at most ${EMAIL_LIMIT} addresses.`,
      ),
    );
  }
  if (!plan) {
    return isSo(row.name);
  }
  const { values, events } = plan;
  const owners = ownersOf(row.owner, change.property === "owner" ? owner : null);
  const next = values.companyId ? await records.companies.find(values.companyId) : undefined;
  const names = new Map([
    ...[row.company, next].flatMap((it) => (it ? [[it.id, it.name] as const] : [])),
    ...owners.map(({ userId, name }) => [userId, name] as const),
  ]);
  const fields = [
    ...fieldsOf(events, names),
    ...(values.companyId !== undefined && row.isMain && row.company
      ? [{ name: "No longer the main contact of", value: row.company.name }]
      : []),
  ];
  const ids = [
    ...(change.property === "owner" ? owners.map((it) => it.userId) : []),
    ...(value ? namedIds(value) : []),
  ];
  return approvable({ kind: "contact", id: row.id, name: row.name }, fields, ids, {
    next: values.name ?? row.name,
    save: () => saveContactChange(records, signerOf(call), plan),
  });
}

async function planChange(
  call: Call,
  { kind, id, change }: z.output<typeof changeInput>,
): Promise<Approvable | string> {
  if ((kind === "company" ? ofContacts : ofCompanies).has(change.property)) {
    return refused(
      kind === "company"
        ? "Only a contact has a role, a company, addresses, a phone number and a link. A company has a website, pages and web addresses."
        : "Only a company has a website, a line about it, a relationship, a main contact, labels, pages and web addresses.",
    );
  }
  const owner =
    change.property === "owner" && change.to !== null ? await memberCalled(call, change.to) : null;
  if (typeof owner === "string") {
    return refused(owner);
  }
  const values =
    change.property === "field"
      ? valuesCalled(await call.records.fields.all(), kind, [
          { name: change.name, value: change.to },
        ])
      : [];
  if (typeof values === "string") {
    return refused(values);
  }
  const [value = null] = values;
  return kind === "company"
    ? planCompanyPart(call, id, change, owner, value)
    : planContactPart(call, id, change, owner, value);
}

/** The work for a company: its projects, and the open issues that have it as customer, the newest first. */
async function workFor(
  { projects, deals, issues }: WorkspaceRecords,
  companyId: string,
  all: Array<IssueSummary>,
) {
  const places = { projects: byId(await projects.choices()), deals: byId(await deals.choices()) };
  const open = all.filter(
    (issue) => isOpen(issue.status) && customerOf(issue, places) === companyId,
  );
  const prefix = await issues.prefix();
  return {
    projects: (await projects.live())
      .filter(({ company }) => company?.id === companyId)
      .map(projectForModel),
    openIssues: {
      total: open.length,
      issues: open.slice(0, SEARCH_LIMIT).map(({ number, title, status, priority, assignee }) => ({
        key: issueKey(prefix, number),
        number,
        title,
        status,
        priority,
        assignee: assignee?.name ?? null,
      })),
    },
  };
}

/** Everyone in a workspace can see and change its companies and contacts, and so can every agent. */
export const customerTools = {
  find_customers: reads({
    setting: {
      title: "Find companies and contacts",
      about: "Finds them by words, owner, relationship, labels and own fields.",
    },
    description: `Finds companies, or the contacts who work there, by name. total says how many there are, and at most 20 come. words must all be somewhere in one: its name, website, line about it, labels or main contact, or the role, company, addresses, phone and link of a contact, or an own field. An email address finds its contact, or with kind company the company of its domain. owner has names of members, me for the one person you work for, or none. relationship and label, by name or none, are of companies, and doNotContact is of contacts. lastContact is the newest call, meeting or email. order is name, or lastContact with the newest first and those without one last. Nobody may write to a contact with doNotContact. ${OWN_FIELDS} ${FIND_FIELDS}`,
    input: findCustomersTool.input,
    run: findCustomers,
  }),
  read_customer: reads({
    setting: {
      title: "Read companies and contacts",
      about:
        "Opens one with its properties, contacts, deals, projects, open issues, pages, links and activity.",
    },
    description:
      "Returns a company with its contacts, deals, projects, open issues, pages and links, or a contact, and the activity, the newest first. That is what happened, and the comments, calls, meetings and emails that people and agents wrote down, with their id. A company also has those of its deals and the updates of its projects, and a contact the calls, meetings and emails in which they took part. about says which deal or company a line belongs to, if it is another. lastContact is the newest call, meeting or email. Much activity comes in parts. Of the open issues the newest 20 of total come, and find_issues with customer finds the rest. id comes from find_customers. The first of the addresses is the one to write to. Never write to a contact with doNotContact. Open a page with read_page. Pages that you cannot open are left out.",
    input: readCustomerTool.input,
    run: ({ runtime, reader, job: { workspaceId } }, { kind, id: given, olderActivity }) =>
      enterAs(
        runtime.database,
        workspaceId,
        reader,
        async (entry): Promise<z.output<typeof readCustomerTool.output> | string> => {
          const { records, workspace } = entry;
          const { companies, contacts } = records;
          const fields = await records.fields.all();
          const ownOf = (of: SalesKind) => fields.filter((field) => field.kind === of);
          const own = ownOf(kind);
          if (kind === "contact") {
            const row = await withId(contacts, kind, given);
            if (typeof row === "string") {
              return row;
            }
            const activity = (await activityOfContact(records, row.id)).flatMap((it) =>
              it.kind === "logged" ? toldOf(it, sayChange, it.about) : toldOf(it, sayChange),
            );
            return {
              ...contactForModel(row, own),
              ownFields: describeFields(own),
              isMain: row.isMain,
              ...newestOf(activity, workspace.timeZone, olderActivity),
            };
          }
          const row = await withId(companies, kind, given);
          if (typeof row === "string") {
            return row;
          }
          const issues = await allIssues(records);
          const about = await aboutDeals(entry, issues);
          const activity = (await activityOfCompany(records, row.id)).flatMap((it) =>
            toldOfCompany(it, about.currency),
          );
          return {
            ...companyForModel(row, own),
            ownFields: describeFields(own),
            contacts: (await contacts.ofCompany(row.id)).map((contact) =>
              contactForModel(contact, ownOf("contact")),
            ),
            deals: (await records.deals.ofCompany(row.id)).map((deal) => dealForModel(deal, about)),
            ...(await workFor(records, row.id, issues)),
            links: (await companies.links(row.id)).map(({ id, title, ...link }) =>
              link.kind === "page"
                ? { id, title, pageId: link.pageId }
                : { id, title, url: link.url },
            ),
            ...newestOf(activity, workspace.timeZone, olderActivity),
          };
        },
      ),
  }),
  create_customer: writes({
    setting: {
      title: "Create companies and contacts",
      about: "Adds them under its own name.",
    },
    description: `Creates a company or a contact under your name. Everyone in the workspace and every agent can read it, also when you work in an Only me thread, so leave out what only the person you work for should know. Look with find_customers first: an address belongs to one contact, and a domain to one company. owner is the name of a member. A company can have a website with https://, one line about it, a relationship, which is prospect unless you say otherwise, and labels by name. A contact can have a role, emails with the one to write to first, phone, link, such as a profile, and doNotContact. company is the ID of where they work. Without it, the domain of the first address finds the company or makes a new one, except at mail providers. null is no company. ${SET_FIELDS}`,
    input: createInput,
    // Nobody adds the same address or domain, and nobody leaves while they become the owner.
    exclusive: () => true,
    ...prepared(planNew),
  }),
  change_customer: writes({
    setting: {
      title: "Change companies and contacts",
      about: "Changes one property, label, own field, page or link.",
    },
    description:
      "Changes one thing about a company or a contact for everyone, under your name. Read it first. Both have name and owner, the name of a member. A company has website, about, relationship, mainContact, the ID of one of its contacts, label, which puts one on or takes it off, page and web, which link a page or an address, and unlink with the id of a link. A contact has role, company, the ID of where they work, phone, link, doNotContact and email. email with to adds an address, with from removes one, and with both replaces it. null clears a property. Both have field, which sets an own field by its name: a text, a number, a day such as 2027-01-29, or the name of a choice. find_customers says in ownFields which there are.",
    input: changeInput,
    exclusive: () => true,
    ...prepared(planChange),
  }),
};
