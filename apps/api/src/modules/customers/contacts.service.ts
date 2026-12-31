import { EMAIL_LIMIT, domainOfEmails } from "@company/shared";
import type {
  ChangeContactInput,
  Contact,
  ContactLine,
  ContactSummary,
  CreateContactInput,
} from "@company/shared";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { byPerson } from "../../database/actors.ts";
import type { Signer } from "../../database/actors.ts";
import { enter } from "../../database/gate.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { differs } from "../../platform/changes.ts";
import { Problem } from "../../platform/problem.ts";
import { inOrder, toLogged } from "../sales-activity/sales-activity.rules.ts";
import { planField } from "../sales-fields/sales-fields.service.ts";
import type { FieldPlan } from "../sales-fields/sales-fields.service.ts";
import type { ContactEvent, ContactRow, ContactValues } from "./activity.schemas.ts";
import { addCompany, adoptDomain } from "./companies.service.ts";
import {
  toContactSummary,
  together,
  alreadyKnown,
  checkOwner,
  alone,
} from "./customers.service.ts";
import type { Target } from "./customers.service.ts";

export async function liveContact({ contacts }: WorkspaceRecords, id: string): Promise<ContactRow> {
  const row = await contacts.now(id);
  if (!row || row.trashedAt) {
    throw new Problem("not_found");
  }
  return row;
}

/** What happened to a contact, with the calls, meetings and emails in which they took part. */
export const activityOfContact = async (
  { contacts, salesActivity, workspaces }: WorkspaceRecords,
  id: string,
): Promise<Array<ContactLine>> =>
  inOrder(
    [...(await contacts.activity(id)), ...toLogged(await salesActivity.withContact(id))],
    await workspaces.timeZone(),
  );

export async function describeContact(records: WorkspaceRecords, id: string): Promise<Contact> {
  const row = await liveContact(records, id);
  return {
    ...toContactSummary(row),
    isMain: row.isMain,
    activity: await activityOfContact(records, row.id),
  };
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
export const readContact = (
  { database }: Runtime,
  actor: Actor,
  { workspaceId, id }: Target,
): Promise<Contact> =>
  enter(database, together(actor, workspaceId), ({ records }) => describeContact(records, id));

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
  const plan = (values: ContactPlan["values"], event: ContactEvent): ContactPlan => ({
    row,
    values,
    events: [event],
    email: null,
    field: null,
  });
  switch (kind) {
    case "owner":
      await checkOwner(records, to);
      return plan({ ownerId: to }, { kind, detail: { from, to } });
    case "company": {
      const company = to === null ? null : await records.companies.find(to);
      if (to !== null && (!company || company.trashedAt)) {
        throw new Problem("invalid");
      }
      return plan({ companyId: to }, { kind, detail: { from, to } });
    }
    case "name":
      return plan({ name: to }, { kind, detail: { from, to } });
    case "doNotContact":
      return plan({ doNotContact: to }, { kind, detail: { from, to } });
    case "role":
    case "phone":
    case "link":
      return plan({ [kind]: to }, { kind, detail: { from, to } });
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
