import {
  EMAIL_LIMIT,
  changeCompanyInput,
  changeContactInput,
  customerKind,
  fieldValue,
  relationship,
  relationshipName,
} from "@company/shared";
import type { SalesKind } from "@company/shared";
import { z } from "zod";
import { isProblem } from "../../../platform/problem.ts";
import { aboutDeals } from "../../deals/deals.service.ts";
import { dealForModel } from "../../deals/deals.text.ts";
import { labelsCalled } from "../../issues/filter-by-name.rules.ts";
import { allIssues } from "../../issues/list.service.ts";
import { newestOf, toldOf } from "../../sales-activity/sales-activity.text.ts";
import { namedIds, valuesCalled } from "../../sales-fields/by-name.rules.ts";
import type { NamedValue } from "../../sales-fields/by-name.rules.ts";
import {
  FIND_FIELDS,
  OWN_FIELDS,
  SET_FIELDS,
  describeFields,
} from "../../sales-fields/sales-fields.text.ts";
import { linkFields } from "../../tools/links.ts";
import { memberCalled } from "../../tools/people.ts";
import { prepared, refused, saved, signerOf } from "../../tools/plan.ts";
import { reads, writes } from "../../tools/tool.ts";
import type { Approvable, Call } from "../../tools/tool.ts";
import { ended, problemsIn, LINKED_ALREADY, NOT_FOUND } from "../../tools/wording.text.ts";
import type { CompanyRow, ContactRow } from "../activity.schemas.ts";
import { noCustomerCalled } from "../by-name.rules.ts";
import { customerWith } from "../by-name.service.ts";
import { activityOfCompany, planCompanyChange, saveCompanyChange } from "../companies.service.ts";
import type { CompanyPlan } from "../companies.service.ts";
import { activityOfContact, planContactChange, saveContactChange } from "../contacts.service.ts";
import type { ContactPlan } from "../contacts.service.ts";
import { findCustomersTool, readCustomerTool, text } from "../customers.schemas.ts";
import type { ChangedCustomer } from "../customers.schemas.ts";
import type { Fields } from "../customers.text.ts";
import {
  line,
  PROPERTY,
  fieldLine,
  whyNot,
  sayChange,
  contactForModel,
  toldOfCompany,
  companyForModel,
} from "../customers.text.ts";
import { createInput, planNew } from "./create-customer.ts";
import { findCustomers } from "./find-customers.ts";
import { workFor } from "./read-customer.ts";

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
  const row = await customerWith(records, "company", given);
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
  const row = await customerWith(records, "contact", given);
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
    run: ({ inRecords }, { kind, id: given, olderActivity }) =>
      inRecords(async (entry): Promise<z.output<typeof readCustomerTool.output> | string> => {
        const { records, workspace } = entry;
        const { companies, contacts } = records;
        const fields = await records.fields.all();
        const ownOf = (of: SalesKind) => fields.filter((field) => field.kind === of);
        const own = ownOf(kind);
        if (kind === "contact") {
          const row = await customerWith(records, kind, given);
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
        const row = await customerWith(records, kind, given);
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
      }),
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
