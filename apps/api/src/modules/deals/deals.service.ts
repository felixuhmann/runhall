import type {
  ChangeDealInput,
  CreateDealInput,
  Deal,
  DealLine,
  DealList,
  DealSummary,
  IssueSummary,
} from "@company/shared";
import { runsWell, todayIn, currency as currencies, followUpsIn } from "@company/shared";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { byPerson } from "../../database/actors.ts";
import type { Signer } from "../../database/actors.ts";
import { enter } from "../../database/gate.ts";
import type { Entry } from "../../database/gate.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { differs } from "../../platform/changes.ts";
import { Problem } from "../../platform/problem.ts";
import {
  alone,
  checkOwner,
  isLinked,
  labelEvent,
  newsOf,
  toContactSummary,
  together,
} from "../customers/customers.service.ts";
import { setCustomerTrashed } from "../customers/trash.service.ts";
import { inOrder, toWritten } from "../sales-activity/sales-activity.rules.ts";
import { planField } from "../sales-fields/sales-fields.service.ts";
import type { FieldPlan } from "../sales-fields/sales-fields.service.ts";
import { dealEvent } from "./deals.schemas.ts";
import type { DealEvent, DealRow, DealValues } from "./deals.schemas.ts";
import type { AboutDeals } from "./deals.text.ts";
import { joinProject, projectFor } from "./project.service.ts";

interface Target {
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
    (await workspaces.find())?.timeZone ?? "UTC",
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
async function checkLive(
  own: { find: (id: string) => Promise<{ trashedAt: Date | null } | undefined> },
  id: string,
) {
  const row = await own.find(id);
  if (!row || row.trashedAt) {
    throw new Problem("invalid");
  }
}
async function stageWith({ stages }: WorkspaceRecords, id: string) {
  const stage = (await stages.all()).find((it) => it.id === id);
  if (!stage) {
    throw new Problem("invalid");
  }
  return stage;
}

/** The day it is for the team. */
export const todayAt = async ({ workspaces }: WorkspaceRecords) =>
  todayIn((await workspaces.find())?.timeZone ?? "UTC", new Date());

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

type Part = "contact" | "label" | "link" | "unlink";
type DealPart = Extract<ChangeDealInput, { property: Part }>;
export interface DealPlan {
  row: DealRow;
  values: Partial<DealValues>;
  events: Array<DealEvent>;
  part: DealPart | null;
  field: FieldPlan | null;
}

async function planPart(
  records: WorkspaceRecords,
  row: DealRow,
  part: DealPart,
): Promise<DealPlan | null> {
  const plan = (...events: Array<DealEvent>): DealPlan => ({
    row,
    values: {},
    events,
    part,
    field: null,
  });
  switch (part.property) {
    case "label": {
      const event = await labelEvent(records, row.labels, part);
      return event && plan(event);
    }
    case "contact": {
      const { contactId, isOn } = part;
      if ((await records.contacts.ofDeal(row.id)).some(({ id }) => id === contactId) === isOn) {
        return null;
      }
      if (isOn) {
        await checkLive(records.contacts, contactId);
      }
      return plan({ kind: "contact", detail: { contactId, added: isOn } });
    }
    case "link":
      return (await isLinked(records, await records.deals.links(row.id), part.to)) ? null : plan();
    case "unlink":
      return (await records.deals.links(row.id)).some(({ id }) => id === part.id) ? plan() : null;
  }
}

/**
 * What it takes to change a deal, or null when it is so already. It writes nothing. Needs the
 * workspace alone and the row as it is then.
 */
export async function planDealChange(
  records: WorkspaceRecords,
  row: DealRow,
  input: ChangeDealInput,
): Promise<DealPlan | null> {
  if (
    input.property === "contact" ||
    input.property === "label" ||
    input.property === "link" ||
    input.property === "unlink"
  ) {
    return planPart(records, row, input);
  }
  if (input.property === "field") {
    const field = await planField(records, "deal", row.fields, input);
    return field && { row, values: {}, events: [field.event], part: null, field };
  }
  const { property: kind, from, to } = input;
  const now = {
    ...row,
    company: row.company.id,
    stage: row.stage.id,
    owner: row.owner?.userId ?? null,
    sentBy: row.sentBy?.id ?? null,
    mainContact: row.mainContact?.id ?? null,
    project: row.project?.id ?? null,
  }[kind];
  if (!differs(now, from, to)) {
    return null;
  }
  const plan = (values: DealPlan["values"], detail: object = { from, to }): DealPlan => ({
    row,
    values,
    events: [dealEvent.parse({ kind, detail })],
    part: null,
    field: null,
  });
  switch (kind) {
    case "description":
      return plan({ description: to }, {});
    case "company":
      await checkLive(records.companies, to);
      if (row.project) {
        await projectFor(records, { ...row, company: { id: to } }, row.project.id);
      }
      return plan({ companyId: to });
    case "project":
      return plan(
        { projectId: to },
        { from: row.project, to: to === null ? null : await projectFor(records, row, to) },
      );
    case "startsOn":
    case "endsOn":
      if (!runsWell({ ...row, [kind]: to })) {
        throw new Problem("invalid");
      }
      return plan({ [kind]: to });
    case "stage": {
      if (row.state !== "open") {
        throw new Problem("deal_closed");
      }
      const next = await stageWith(records, to);
      return plan({ stageId: to }, { from: row.stage.name, to: next.name });
    }
    case "owner":
      await checkOwner(records, to);
      return plan({ ownerId: to });
    case "sentBy":
    case "mainContact":
      if (to !== null) {
        await checkLive(records.contacts, to);
      }
      return plan(kind === "sentBy" ? { sentById: to } : { mainContactId: to });
    default:
      return plan({ [kind]: to });
  }
}

export async function saveDealChange(
  records: WorkspaceRecords,
  by: Signer,
  { row, values, events, part, field }: DealPlan,
) {
  const { id } = row;
  const { deals } = records;
  if (field) {
    await records.fields.set(id, field.field, field.to);
  }
  // Whoever becomes the main contact takes part.
  if (values.mainContactId) {
    await deals.setContact(id, values.mainContactId, true);
  }
  if (Object.keys(values).length > 0) {
    await deals.change(id, values);
  }
  for (const event of events) {
    const position = await newsOf(records, { kind: "deal", id }, event);
    await deals.record(by, id, event, { position });
  }
  if (values.projectId !== undefined) {
    await joinProject(records, by, row, values.projectId);
  }
  switch (part?.property) {
    case "contact":
      await deals.setContact(id, part.contactId, part.isOn);
      break;
    case "label":
      await deals.setLabel(id, part.labelId, part.isOn);
      break;
    case "link":
      await deals.addLink(id, part.to);
      break;
    case "unlink":
      await deals.removeLink(id, part.id);
      break;
    case undefined:
  }
}
export const changeDeal = (
  { database }: Runtime,
  actor: Actor,
  { workspaceId, id }: Target,
  input: ChangeDealInput,
): Promise<Deal> =>
  enter(database, alone(actor, workspaceId), async ({ records }) => {
    const plan = await planDealChange(records, await liveDeal(records, id), input);
    if (plan) {
      await saveDealChange(records, byPerson(actor), plan);
    }
    return describeDeal(records, id, actor);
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
