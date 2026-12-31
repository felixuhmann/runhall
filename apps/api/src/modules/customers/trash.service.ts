import type { Company, Contact, SalesKind, TrashedCustomer } from "@company/shared";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { byPerson } from "../../database/actors.ts";
import type { Signer } from "../../database/actors.ts";
import { enter } from "../../database/gate.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { Problem } from "../../platform/problem.ts";
import { daysLeft } from "../workspaces/trash.rules.ts";
import type { TrashMove } from "../workspaces/trash.rules.ts";
import { describeCompany } from "./companies.service.ts";
import { describeContact } from "./contacts.service.ts";
import { together, alone } from "./customers.service.ts";
import type { Target } from "./customers.service.ts";
import { STAYS } from "./customers.text.ts";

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
/** What moving a company, a contact or a deal would do. Null when there is none with this ID. */
export async function customerMove(
  { companies, contacts, deals, issues }: WorkspaceRecords,
  { kind, id }: { kind: SalesKind; id: string },
): Promise<TrashMove | null> {
  const row = await { company: companies, contact: contacts, deal: deals }[kind].find(id);
  if (!row) {
    return null;
  }
  const isTrashed = row.trashedAt !== null;
  const move = { item: { kind, id, name: row.name }, isTrashed, along: [], first: null };
  if (kind === "company") {
    const along = isTrashed
      ? [...(await contacts.trashed()), ...(await deals.trashed())].filter(
          ({ withCompany }) => withCompany?.id === id,
        )
      : [...(await contacts.ofCompany(id)), ...(await deals.ofCompany(id))];
    const hasWork = (await companies.ofWork()).some((company) => company.id === id);
    return { ...move, along, stays: hasWork ? STAYS.company : null };
  }
  const deal = kind === "deal" ? await deals.find(id) : undefined;
  if (!deal) {
    return { ...move, stays: null };
  }
  const hasFollowUps = (await issues.ofCustomer({ dealId: id })).length > 0;
  const customer = await companies.find(deal.company.id);
  return {
    ...move,
    first: customer?.trashedAt ? customer : null,
    stays: hasFollowUps ? STAYS.deal : null,
  };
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
