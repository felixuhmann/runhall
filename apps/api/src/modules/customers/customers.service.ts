import { EMAIL_LIMIT, domainOfEmail, domainOfEmails, domainOfWebsite } from "@company/shared";
import type {
  ActivityTarget,
  ChangeCompanyInput,
  ChangeContactInput,
  Company,
  CompanyLine,
  CompanySummary,
  Contact,
  ContactLine,
  ContactSummary,
  CreateCompanyInput,
  CreateContactInput,
  CustomerKind,
  CustomerName,
  Label,
  LinkTarget,
  SalesKind,
  TrashedCustomer,
  WorkLink,
} from "@company/shared";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { byPerson } from "../../database/actors.ts";
import type { Signer } from "../../database/actors.ts";
import { enter } from "../../database/gate.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { differs } from "../../platform/changes.ts";
import { Problem } from "../../platform/problem.ts";
import type { DealEvent } from "../deals/deals.schemas.ts";
import { daysLeft } from "../pages/pages.rules.ts";
import {
  fromElsewhere,
  inOrder,
  toLogged,
  toWritten,
} from "../sales-activity/sales-activity.rules.ts";
import { planField } from "../sales-fields/sales-fields.service.ts";
import type { FieldPlan } from "../sales-fields/sales-fields.service.ts";
import { companyEvent, contactEvent } from "./activity.rules.ts";
import type {
  CompanyEvent,
  CompanyRow,
  CompanyValues,
  ContactEvent,
  ContactRow,
  ContactValues,
} from "./activity.rules.ts";

interface Target {
  workspaceId: string;
  id: string;
}

const toCompanySummary = ({ trashedAt: _, ...summary }: CompanyRow): CompanySummary => summary;
export const toContactSummary = ({
  trashedAt: _,
  companyId: __,
  isMain: ___,
  ...summary
}: ContactRow): ContactSummary => summary;

/**
 * One in Trash gives the same answer as one that is missing. The ID of one that was merged leads to
 * the one that stayed.
 */
export async function liveCompany(
  { companies }: WorkspaceRecords,
  id: string,
): Promise<CompanyRow> {
  const row = await companies.now(id);
  if (!row || row.trashedAt) {
    throw new Problem("not_found");
  }
  return row;
}
export async function liveContact({ contacts }: WorkspaceRecords, id: string): Promise<ContactRow> {
  const row = await contacts.now(id);
  if (!row || row.trashedAt) {
    throw new Problem("not_found");
  }
  return row;
}

/** What happened to a company, its deals and its projects, and what was written about them. */
export async function activityOfCompany(
  { companies, deals, projects, salesActivity, workspace }: WorkspaceRecords,
  id: string,
): Promise<Array<CompanyLine>> {
  return inOrder(
    [
      ...(await companies.activity(id)),
      ...toWritten(await salesActivity.of({ kind: "company", id })),
      ...fromElsewhere(
        await deals.activityFor(id),
        await salesActivity.ofDealsFor(id),
        await deals.ofCompany(id),
        await projects.updatesFor(id),
      ),
    ],
    (await workspace())?.timeZone ?? "UTC",
  );
}
/** What happened to a contact, with the calls, meetings and emails in which they took part. */
export const activityOfContact = async (
  { contacts, salesActivity, workspace }: WorkspaceRecords,
  id: string,
): Promise<Array<ContactLine>> =>
  inOrder(
    [...(await contacts.activity(id)), ...toLogged(await salesActivity.withContact(id))],
    (await workspace())?.timeZone ?? "UTC",
  );

export async function describeCompany(
  records: WorkspaceRecords,
  given: string,
  actor: Actor,
): Promise<Company> {
  const { companies, contacts, salesActivity, threads } = records;
  const row = await liveCompany(records, given);
  const { id } = row;
  return {
    ...toCompanySummary(row),
    contacts: (await contacts.ofCompany(id)).map(toContactSummary),
    links: await companies.links(id),
    activity: await activityOfCompany(records, id),
    threads: await threads.workOn({ kind: "company", id }),
    ...(await salesActivity.followed({ kind: "company", id }, actor.id)),
  };
}
export async function describeContact(records: WorkspaceRecords, id: string): Promise<Contact> {
  const row = await liveContact(records, id);
  return {
    ...toContactSummary(row),
    isMain: row.isMain,
    activity: await activityOfContact(records, row.id),
  };
}

/** Whoever writes about customers has the workspace alone, as for projects. */
export const alone = (actor: Actor, workspaceId: string) =>
  ({ userId: actor.id, workspaceId, lock: true }) as const;
export const together = (actor: Actor, workspaceId: string) =>
  ({ userId: actor.id, workspaceId, isSnapshot: true }) as const;

export function listCompanies(
  { database }: Runtime,
  actor: Actor,
  workspaceId: string,
): Promise<Array<CompanySummary>> {
  return enter(database, { userId: actor.id, workspaceId }, async ({ records }) =>
    (await records.companies.live()).map(toCompanySummary),
  );
}
export function listContacts(
  { database }: Runtime,
  actor: Actor,
  workspaceId: string,
): Promise<Array<ContactSummary>> {
  return enter(database, { userId: actor.id, workspaceId }, async ({ records }) =>
    (await records.contacts.live()).map(toContactSummary),
  );
}
export const readCompany = (
  { database }: Runtime,
  actor: Actor,
  { workspaceId, id }: Target,
): Promise<Company> =>
  enter(database, together(actor, workspaceId), ({ records }) =>
    describeCompany(records, id, actor),
  );
export const readContact = (
  { database }: Runtime,
  actor: Actor,
  { workspaceId, id }: Target,
): Promise<Contact> =>
  enter(database, together(actor, workspaceId), ({ records }) => describeContact(records, id));

/** What is in Trash, the last one first. */
export async function trashedCustomers({
  companies,
  contacts,
  deals,
}: WorkspaceRecords): Promise<Array<TrashedCustomer>> {
  const rows = [
    ...(await companies.trashed()).map((row) => ({
      ...row,
      kind: "company" as const,
      withCompany: null,
    })),
    ...(await contacts.trashed()).map((row) => ({ ...row, kind: "contact" as const })),
    ...(await deals.trashed()).map((row) => ({ ...row, kind: "deal" as const })),
  ];
  return rows
    .toSorted((one, other) => other.trashedAt.getTime() - one.trashedAt.getTime())
    .map(({ trashedAt, ...customer }) => ({ ...customer, daysLeft: daysLeft(trashedAt) }));
}
export const listTrashedCustomers = (
  { database }: Runtime,
  actor: Actor,
  workspaceId: string,
): Promise<Array<TrashedCustomer>> =>
  enter(database, together(actor, workspaceId), ({ records }) => trashedCustomers(records));

/** The company that someone chose as a customer. Needs either workspace lock, so that it stays. */
export async function chosenCustomer(
  { companies }: WorkspaceRecords,
  id: string | null,
): Promise<CustomerName | null> {
  const company = id === null ? null : await companies.find(id);
  if (company === undefined || company?.trashedAt) {
    throw new Problem("invalid");
  }
  return company && { id: company.id, name: company.name };
}

/**
 * The number of a change among the news of a company or deal, or null when it is none. Whoever
 * becomes the owner hears of it and follows from then on. Needs the workspace alone.
 */
export async function newsOf(
  { salesActivity }: WorkspaceRecords,
  about: ActivityTarget,
  event: CompanyEvent | DealEvent,
): Promise<number | null> {
  if (event.kind !== "owner" || event.detail.to === null) {
    return null;
  }
  const position = await salesActivity.nextNews(about);
  await salesActivity.follow(about, [event.detail.to], position - 1);
  return position;
}

/** Needs the workspace alone, so that nobody chosen here can go in between. */
export async function checkOwner(records: WorkspaceRecords, userId: string | null) {
  if (userId !== null && !(await records.member(userId))) {
    throw new Problem("invalid");
  }
}
const alreadyKnown = (kind: CustomerKind, { id, name, trashedAt }: CompanyRow | ContactRow) =>
  new Problem("already_known", { known: { kind, id, name, isTrashed: trashedAt !== null } });

/** The domain of a website, which nobody else may have. */
async function claimedDomain(
  { companies }: WorkspaceRecords,
  website: string | null,
  id: string,
): Promise<string | null> {
  const domain = website && domainOfWebsite(website);
  const holder = domain && (await companies.withDomain(domain));
  if (holder && holder.id !== id) {
    throw alreadyKnown("company", holder);
  }
  return domain;
}
/** The first domain of these addresses that no other company has. */
async function freeDomain({ companies }: WorkspaceRecords, emails: Array<string>, id: string) {
  for (const email of emails) {
    const domain = domainOfEmail(email);
    const holder = domain && (await companies.withDomain(domain));
    if (domain && (!holder || holder.id === id)) {
      return domain;
    }
  }
  return null;
}
/** A company that nothing recognizes yet gets the domain of the first address that arrives. */
export async function adoptDomain(records: WorkspaceRecords, id: string, emails: Array<string>) {
  const company = await records.companies.find(id);
  if (company?.domain === null) {
    const domain = await freeDomain(records, emails, id);
    if (domain) {
      await records.companies.change(id, { domain });
    }
  }
}

export async function checkCompany(
  records: WorkspaceRecords,
  { id, website, ownerId, labelIds }: CreateCompanyInput,
): Promise<string | null> {
  const domain = await claimedDomain(records, website, id);
  await checkOwner(records, ownerId);
  const all = new Set((await records.labels.all()).map((label) => label.id));
  if (!labelIds.every((labelId) => all.has(labelId))) {
    throw new Problem("invalid");
  }
  return domain;
}

/**
 * Makes a company, or finds what the same request made before. It looks for that first, because the
 * owner can have left since. Needs the workspace alone.
 */
export async function addCompany(
  records: WorkspaceRecords,
  by: Signer,
  input: CreateCompanyInput,
): Promise<void> {
  const { companies } = records;
  const known = await companies.now(input.id);
  if (known && !known.trashedAt) {
    return;
  }
  if (known) {
    throw new Problem("already_created");
  }
  const { labelIds, ...values } = input;
  const domain = await checkCompany(records, input);
  if (!(await companies.create({ ...values, domain, mainContactId: null }))) {
    throw new Problem("already_created");
  }
  await companies.record(by, input.id, { kind: "created", detail: {} });
  const about = { kind: "company", id: input.id } as const;
  await records.salesActivity.follow(about, [by.id], 0);
  if (input.ownerId !== null && input.ownerId !== by.id) {
    const event = { kind: "owner", detail: { from: null, to: input.ownerId } } as const;
    await companies.record(by, input.id, event, await newsOf(records, about, event));
  }
  for (const labelId of new Set(labelIds)) {
    await companies.setLabel(input.id, labelId, true);
  }
}
export const createCompany = (
  { database }: Runtime,
  actor: Actor,
  workspaceId: string,
  input: CreateCompanyInput,
): Promise<Company> =>
  enter(database, alone(actor, workspaceId), async ({ records }) => {
    await addCompany(records, byPerson(actor), input);
    return describeCompany(records, input.id, actor);
  });

/**
 * Refuses a contact that cannot be made, and says where it works. Instead of a new company it takes
 * the one that has the domain. Writes nothing.
 */
export async function checkContact(
  records: WorkspaceRecords,
  { company, emails, ownerId }: CreateContactInput,
): Promise<{ id: string; name: string; isNew: boolean } | null> {
  const holder = await records.contacts.withEmail(emails);
  if (holder) {
    throw alreadyKnown("contact", holder);
  }
  await checkOwner(records, ownerId);
  if (company.kind === "none") {
    return null;
  }
  if (company.kind === "known") {
    const row = await records.companies.find(company.id);
    if (!row || row.trashedAt) {
      throw new Problem("invalid");
    }
    return { id: row.id, name: row.name, isNew: false };
  }
  const domain = domainOfEmails(emails);
  const same = domain && (await records.companies.withDomain(domain));
  if (same && same.trashedAt) {
    throw alreadyKnown("company", same);
  }
  return same
    ? { id: same.id, name: same.name, isNew: false }
    : { id: company.id, name: company.name, isNew: true };
}

export async function addContact(
  records: WorkspaceRecords,
  by: Signer,
  input: CreateContactInput,
): Promise<void> {
  const { contacts } = records;
  const known = await contacts.now(input.id);
  if (known && !known.trashedAt) {
    return;
  }
  if (known) {
    throw new Problem("already_created");
  }
  const { company: _, emails, ...values } = input;
  const company = await checkContact(records, input);
  if (company?.isNew) {
    await addCompany(records, by, {
      id: company.id,
      name: company.name,
      website: null,
      about: null,
      relationship: "prospect",
      ownerId: input.ownerId,
      labelIds: [],
    });
  }
  if (!(await contacts.create({ ...values, companyId: company?.id ?? null }))) {
    throw new Problem("already_created");
  }
  await contacts.record(by, input.id, { kind: "created", detail: {} });
  for (const email of emails) {
    await contacts.addEmail(input.id, email);
  }
  if (company) {
    await adoptDomain(records, company.id, emails);
  }
}
export const createContact = (
  { database }: Runtime,
  actor: Actor,
  workspaceId: string,
  input: CreateContactInput,
): Promise<Contact> =>
  enter(database, alone(actor, workspaceId), async ({ records }) => {
    await addContact(records, byPerson(actor), input);
    return describeContact(records, input.id);
  });

type CompanyChange<Property extends ChangeCompanyInput["property"]> = Extract<
  ChangeCompanyInput,
  { property: Property }
>;
export interface CompanyPlan {
  row: CompanyRow;
  values: Partial<CompanyValues>;
  events: Array<CompanyEvent>;
  part: CompanyChange<"label" | "link" | "unlink"> | null;
  field: FieldPlan | null;
}

/** Whether this link is among those of now. Only what whoever acts can open can be linked. */
export async function isLinked(
  { pages }: WorkspaceRecords,
  links: Array<WorkLink>,
  to: LinkTarget,
): Promise<boolean> {
  if (to.kind === "page") {
    const page = await pages.find(to.pageId);
    if (!page || page.trashedAt) {
      throw new Problem("invalid");
    }
    return links.some((link) => link.kind === "page" && link.pageId === to.pageId);
  }
  const known = links.find((link) => link.kind === "web" && link.url === to.url);
  if (known && known.title !== to.title) {
    throw new Problem("changed_elsewhere");
  }
  return known !== undefined;
}

/** What to say of a label that goes on or comes off, or null when it is so already. */
export async function labelEvent(
  { labels }: WorkspaceRecords,
  now: Array<Label>,
  { labelId, isOn }: { labelId: string; isOn: boolean },
) {
  if (now.some(({ id }) => id === labelId) === isOn) {
    return null;
  }
  const label = (await labels.all()).find(({ id }) => id === labelId);
  if (!label) {
    throw new Problem("invalid");
  }
  return { kind: "label", detail: { label, added: isOn } } as const;
}

/**
 * What it takes to change a company, or null when it is so already. It writes nothing. Needs the
 * workspace alone and the row as it is then.
 */
export async function planCompanyChange(
  records: WorkspaceRecords,
  row: CompanyRow,
  input: ChangeCompanyInput,
): Promise<CompanyPlan | null> {
  if (input.property === "label") {
    const event = await labelEvent(records, row.labels, input);
    return event && { row, values: {}, events: [event], part: input, field: null };
  }
  if (input.property === "field") {
    const field = await planField(records, "company", row.fields, input);
    return field && { row, values: {}, events: [field.event], part: null, field };
  }
  if (input.property === "link" || input.property === "unlink") {
    const links = await records.companies.links(row.id);
    const isSo =
      input.property === "link"
        ? await isLinked(records, links, input.to)
        : !links.some(({ id }) => id === input.id);
    return isSo ? null : { row, values: {}, events: [], part: input, field: null };
  }
  const { property: kind, from, to } = input;
  const now = {
    ...row,
    owner: row.owner?.userId ?? null,
    mainContact: row.mainContact?.id ?? null,
  }[kind];
  if (!differs(now, from, to)) {
    return null;
  }
  const plan = (values: CompanyPlan["values"]): CompanyPlan => ({
    row,
    values,
    events: [companyEvent.parse({ kind, detail: { from, to } })],
    part: null,
    field: null,
  });
  switch (kind) {
    case "owner":
      await checkOwner(records, to);
      return plan({ ownerId: to });
    case "mainContact":
      if (to !== null && !(await records.contacts.ofCompany(row.id)).some(({ id }) => id === to)) {
        throw new Problem("invalid");
      }
      return plan({ mainContactId: to });
    case "website": {
      const emails = (await records.contacts.ofCompany(row.id)).flatMap((it) => it.emails);
      const domain =
        (await claimedDomain(records, to, row.id)) ?? (await freeDomain(records, emails, row.id));
      return plan({ website: to, domain });
    }
    default:
      return plan({ [kind]: to });
  }
}

export async function saveCompanyChange(
  records: WorkspaceRecords,
  by: Signer,
  { row: { id }, values, events, part, field }: CompanyPlan,
) {
  const { companies } = records;
  if (Object.keys(values).length > 0) {
    await companies.change(id, values);
  }
  for (const event of events) {
    await companies.record(by, id, event, await newsOf(records, { kind: "company", id }, event));
  }
  if (part?.property === "label") {
    await companies.setLabel(id, part.labelId, part.isOn);
  }
  if (part?.property === "link") {
    await companies.addLink(id, part.to);
  }
  if (part?.property === "unlink") {
    await companies.removeLink(id, part.id);
  }
  if (field) {
    await records.fields.set(id, field.field, field.to);
  }
}
export const changeCompany = (
  { database }: Runtime,
  actor: Actor,
  { workspaceId, id }: Target,
  input: ChangeCompanyInput,
): Promise<Company> =>
  enter(database, alone(actor, workspaceId), async ({ records }) => {
    const plan = await planCompanyChange(records, await liveCompany(records, id), input);
    if (plan) {
      await saveCompanyChange(records, byPerson(actor), plan);
    }
    return describeCompany(records, id, actor);
  });

export interface ContactPlan {
  row: ContactRow;
  values: Partial<ContactValues>;
  events: Array<ContactEvent>;
  email: { from: string | null; to: string | null } | null;
  field: FieldPlan | null;
}

/** What to do with the addresses, or null when they are as asked already. */
async function emailPlan(
  { contacts }: WorkspaceRecords,
  { id, emails }: ContactRow,
  { from, to }: Extract<ChangeContactInput, { property: "email" }>,
): Promise<ContactPlan["email"]> {
  const isThere = (address: string | null) => address !== null && emails.includes(address);
  if (from === to || (!isThere(from) && (to === null || isThere(to)))) {
    return null;
  }
  if (from !== null && !isThere(from)) {
    throw new Problem("changed_elsewhere");
  }
  if (to === null || isThere(to)) {
    return { from, to: null };
  }
  const holder = await contacts.withEmail([to]);
  if (holder && holder.id !== id) {
    throw alreadyKnown("contact", holder);
  }
  if (from === null && emails.length >= EMAIL_LIMIT) {
    throw new Problem("invalid");
  }
  return { from, to };
}

/** What it takes to change a contact, as `planCompanyChange` for a company. */
export async function planContactChange(
  records: WorkspaceRecords,
  row: ContactRow,
  input: ChangeContactInput,
): Promise<ContactPlan | null> {
  if (input.property === "email") {
    const email = await emailPlan(records, row, input);
    return (
      email && { row, values: {}, events: [{ kind: "email", detail: email }], email, field: null }
    );
  }
  if (input.property === "field") {
    const field = await planField(records, "contact", row.fields, input);
    return field && { row, values: {}, events: [field.event], email: null, field };
  }
  const { property: kind, from, to } = input;
  const now = { ...row, owner: row.owner?.userId ?? null, company: row.company?.id ?? null }[kind];
  if (!differs(now, from, to)) {
    return null;
  }
  const plan = (values: ContactPlan["values"]): ContactPlan => ({
    row,
    values,
    events: [contactEvent.parse({ kind, detail: { from, to } })],
    email: null,
    field: null,
  });
  switch (kind) {
    case "owner":
      await checkOwner(records, to);
      return plan({ ownerId: to });
    case "company": {
      const company = to === null ? null : await records.companies.find(to);
      if (to !== null && (!company || company.trashedAt)) {
        throw new Problem("invalid");
      }
      return plan({ companyId: to });
    }
    default:
      return plan({ [kind]: to });
  }
}

/** Whoever moves to another company is no longer the main contact of the old one, also in Trash. */
export async function leaveCompany({ companies }: WorkspaceRecords, by: Signer, row: ContactRow) {
  const old = row.companyId === null ? undefined : await companies.find(row.companyId);
  if (old?.mainContact?.id === row.id) {
    await companies.change(old.id, { mainContactId: null });
    await companies.record(by, old.id, {
      kind: "mainContact",
      detail: { from: row.id, to: null },
    });
  }
}

export async function saveContactChange(
  records: WorkspaceRecords,
  by: Signer,
  { row, values, events, email, field }: ContactPlan,
) {
  const { contacts } = records;
  if (values.companyId !== undefined) {
    await leaveCompany(records, by, row);
  }
  if (Object.keys(values).length > 0) {
    await contacts.change(row.id, values);
  }
  for (const event of events) {
    await contacts.record(by, row.id, event);
  }
  if (email && email.from !== null) {
    await contacts.replaceEmail(row.id, email.from, email.to);
  } else if (email && email.to !== null) {
    await contacts.addEmail(row.id, email.to);
  }
  if (field) {
    await records.fields.set(row.id, field.field, field.to);
  }
  const now = await contacts.find(row.id);
  if (now?.companyId && (values.companyId || email?.to)) {
    await adoptDomain(records, now.companyId, now.emails);
  }
}
export const changeContact = (
  { database }: Runtime,
  actor: Actor,
  { workspaceId, id }: Target,
  input: ChangeContactInput,
): Promise<Contact> =>
  enter(database, alone(actor, workspaceId), async ({ records }) => {
    const plan = await planContactChange(records, await liveContact(records, id), input);
    if (plan) {
      await saveContactChange(records, byPerson(actor), plan);
    }
    return describeContact(records, id);
  });

/**
 * Doing either twice changes nothing the second time. A company takes along its contacts and deals
 * that are not in Trash yet, and brings back exactly those. A deal comes back only to a company that
 * is not in Trash. The projects and issues of a company or a deal stay and show it only while it is
 * not in Trash. Needs the workspace alone.
 */
export async function setCustomerTrashed(
  { companies, contacts, deals, issues }: WorkspaceRecords,
  by: Signer,
  { kind, id }: { kind: SalesKind; id: string },
  isTrashed: boolean,
) {
  const own = { company: companies, contact: contacts, deal: deals }[kind];
  const row = await own.find(id);
  if (!row) {
    throw new Problem("not_found");
  }
  if ((row.trashedAt !== null) === isTrashed) {
    return;
  }
  const deal = kind === "deal" && !isTrashed ? await deals.find(id) : undefined;
  if (deal && (await companies.find(deal.company.id))?.trashedAt) {
    throw new Problem("company_in_trash");
  }
  const event = { kind: isTrashed ? "trashed" : "restored", detail: {} } as const;
  const along = await own.setTrashedAt(id, isTrashed ? new Date() : null);
  await own.record(by, id, event);
  if (kind === "deal") {
    await issues.touch(await issues.ofCustomer({ dealId: id }));
  }
  if (along) {
    await issues.touch(await issues.ofCustomer({ companyId: id }));
    for (const contactId of along.contacts) {
      await contacts.record(by, contactId, event);
    }
    for (const dealId of along.deals) {
      await deals.record(by, dealId, event);
    }
  }
}
type CustomerTarget = Target & { kind: SalesKind };
export const trashCustomer = (
  { database }: Runtime,
  actor: Actor,
  { workspaceId, ...target }: CustomerTarget,
): Promise<null> =>
  enter(database, alone(actor, workspaceId), async ({ records }) => {
    await setCustomerTrashed(records, byPerson(actor), target, true);
    return null;
  });
export const restoreCompany = (
  { database }: Runtime,
  actor: Actor,
  { workspaceId, id }: Target,
): Promise<Company> =>
  enter(database, alone(actor, workspaceId), async ({ records }) => {
    await setCustomerTrashed(records, byPerson(actor), { kind: "company", id }, false);
    return describeCompany(records, id, actor);
  });
export const restoreContact = (
  { database }: Runtime,
  actor: Actor,
  { workspaceId, id }: Target,
): Promise<Contact> =>
  enter(database, alone(actor, workspaceId), async ({ records }) => {
    await setCustomerTrashed(records, byPerson(actor), { kind: "contact", id }, false);
    return describeContact(records, id);
  });

/**
 * For someone who asks for it. Deleting it twice changes nothing the second time, and neither does
 * the ID of one that was merged.
 */
export const deleteContact = (
  { database }: Runtime,
  actor: Actor,
  { workspaceId, id }: Target,
): Promise<null> =>
  enter(database, alone(actor, workspaceId), async ({ records }) => {
    await records.contacts.remove(id);
    return null;
  });
