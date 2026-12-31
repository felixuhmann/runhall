import type {
  CreateDealInput,
  Deal,
  DealLine,
  DealList,
  DealSummary,
  IssueSummary,
} from "@company/shared";
import { todayIn, currency as currencies, followUpsIn } from "@company/shared";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { byPerson } from "../../database/actors.ts";
import type { Signer } from "../../database/actors.ts";
import { enter } from "../../database/gate.ts";
import type { Entry } from "../../database/gate.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { Problem } from "../../platform/problem.ts";
import {
  alone,
  checkOwner,
  newsOf,
  toContactSummary,
  together,
} from "../customers/customers.service.ts";
import { setCustomerTrashed } from "../customers/trash.service.ts";
import { inOrder, toWritten } from "../sales-activity/sales-activity.rules.ts";
import type { DealRow, DealValues } from "./deals.schemas.ts";
import type { AboutDeals } from "./deals.text.ts";

export interface Target {
  workspaceId: string;
  id: string;
}

const toDealSummary = ({ trashedAt: _, description: __, ...summary }: DealRow): DealSummary =>
  summary;

/** One in Trash gives the same answer as one that is missing. */
export async function liveDeal({ deals }: WorkspaceRecords, id: string): Promise<DealRow> {
  const row = await deals.find(id);
  if (!row || row.trashedAt) {
    throw new Problem("not_found");
  }
  return row;
}
/** What happened to a deal, and what was written about it. */
export const activityOfDeal = async (
  { deals, salesActivity, workspaces }: WorkspaceRecords,
  id: string,
): Promise<Array<DealLine>> =>
  inOrder(
    [...(await deals.activity(id)), ...toWritten(await salesActivity.of({ kind: "deal", id }))],
    await workspaces.timeZone(),
  );
export async function describeDeal(
  records: WorkspaceRecords,
  id: string,
  actor: Actor,
): Promise<Deal> {
  const row = await liveDeal(records, id);
  return {
    ...toDealSummary(row),
    description: row.description,
    contacts: (await records.contacts.ofDeal(id)).map(toContactSummary),
    links: await records.deals.links(id),
    activity: await activityOfDeal(records, id),
    threads: await records.threads.workOn({ kind: "deal", id }),
    ...(await records.salesActivity.followed({ kind: "deal", id }, actor.id)),
  };
}

export const listDeals = (
  { database }: Runtime,
  actor: Actor,
  workspaceId: string,
): Promise<DealList> =>
  enter(database, together(actor, workspaceId), async ({ records }) => ({
    stages: await records.stages.all(),
    deals: (await records.deals.live()).map(toDealSummary),
    views: await records.views.all("deal"),
  }));
export const readDeal = (
  { database }: Runtime,
  actor: Actor,
  { workspaceId, id }: Target,
): Promise<Deal> =>
  enter(database, together(actor, workspaceId), ({ records }) => describeDeal(records, id, actor));

/** Needs the workspace alone, as `checkOwner`. */
export async function checkLive(
  own: { find: (id: string) => Promise<{ trashedAt: Date | null } | undefined> },
  id: string,
) {
  const row = await own.find(id);
  if (!row || row.trashedAt) {
    throw new Problem("invalid");
  }
}
export async function stageWith({ stages }: WorkspaceRecords, id: string) {
  const stage = (await stages.all()).find((it) => it.id === id);
  if (!stage) {
    throw new Problem("invalid");
  }
  return stage;
}

/** The day it is for the team. */
export const todayAt = async ({ workspaces }: WorkspaceRecords) =>
  todayIn(await workspaces.timeZone(), new Date());

/**
 * Makes a deal, or finds what the same request made before. It looks for that first, because what it
 * names can be gone since. `renewal` is what one gets that carries another on. Needs the workspace
 * alone.
 */
export async function addDeal(
  records: WorkspaceRecords,
  by: Signer,
  { contactIds, labelIds, ...values }: CreateDealInput,
  renewal: Partial<Pick<DealValues, "projectId" | "renewsId" | "startsOn">> = {},
): Promise<void> {
  const { companies, contacts, deals, labels } = records;
  const { id } = values;
  const known = await deals.find(id);
  if (known && !known.trashedAt) {
    return;
  }
  if (known) {
    throw new Problem("already_created");
  }
  await checkLive(companies, values.companyId);
  await stageWith(records, values.stageId);
  await checkOwner(records, values.ownerId);
  for (const contactId of [...contactIds, ...(values.sentById ? [values.sentById] : [])]) {
    await checkLive(contacts, contactId);
  }
  const all = new Set((await labels.all()).map((label) => label.id));
  if (!labelIds.every((labelId) => all.has(labelId))) {
    throw new Problem("invalid");
  }
  if (!(await deals.create({ ...values, ...renewal, addedOn: await todayAt(records) }))) {
    throw new Problem("already_created");
  }
  await deals.record(by, id, { kind: "created", detail: {} });
  await records.salesActivity.follow({ kind: "deal", id }, [by.id], 0);
  if (values.ownerId !== null && values.ownerId !== by.id) {
    const event = { kind: "owner", detail: { from: null, to: values.ownerId } } as const;
    const position = await newsOf(records, { kind: "deal", id }, event);
    await deals.record(by, id, event, { position });
  }
  for (const contactId of contactIds) {
    await deals.setContact(id, contactId, true);
  }
  const [mainContactId] = contactIds;
  if (mainContactId) {
    await deals.change(id, { mainContactId });
  }
  for (const labelId of new Set(labelIds)) {
    await deals.setLabel(id, labelId, true);
  }
}
export const createDeal = (
  { database }: Runtime,
  actor: Actor,
  workspaceId: string,
  input: CreateDealInput,
): Promise<Deal> =>
  enter(database, alone(actor, workspaceId), async ({ records }) => {
    await addDeal(records, byPerson(actor), input);
    return describeDeal(records, input.id, actor);
  });

export const restoreDeal = (
  { database }: Runtime,
  actor: Actor,
  { workspaceId, id }: Target,
): Promise<Deal> =>
  enter(database, alone(actor, workspaceId), async ({ records }) => {
    await setCustomerTrashed(records, byPerson(actor), { kind: "deal", id }, false);
    return describeDeal(records, id, actor);
  });

export async function aboutDeals(
  { records, workspace }: Pick<Entry, "records" | "workspace">,
  issues: Array<IssueSummary>,
): Promise<AboutDeals> {
  return {
    currency: currencies.parse(workspace.currency),
    own: (await records.fields.all()).filter(({ kind }) => kind === "deal"),
    followUps: followUpsIn(issues),
    prefix: workspace.issuePrefix,
  };
}
