import type { ChangeDealInput, Deal } from "@company/shared";
import { runsWell } from "@company/shared";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { byPerson } from "../../database/actors.ts";
import type { Signer } from "../../database/actors.ts";
import { enter } from "../../database/gate.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { differs } from "../../platform/changes.ts";
import { Problem } from "../../platform/problem.ts";
import { alone, checkOwner, isLinked, labelEvent, newsOf } from "../customers/customers.service.ts";
import { planField } from "../sales-fields/sales-fields.service.ts";
import type { FieldPlan } from "../sales-fields/sales-fields.service.ts";
import type { DealEvent, DealRow, DealValues } from "./deals.schemas.ts";
import { checkLive, stageWith, liveDeal, describeDeal } from "./deals.service.ts";
import type { Target } from "./deals.service.ts";
import { joinProject, projectFor } from "./project.service.ts";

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

/** What a change calls its properties, with the ID of each that is a record of its own. */
const valuesOf = (row: DealRow) => ({
  ...row,
  company: row.company.id,
  stage: row.stage.id,
  owner: row.owner?.userId ?? null,
  sentBy: row.sentBy?.id ?? null,
  mainContact: row.mainContact?.id ?? null,
  project: row.project?.id ?? null,
});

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
  const now = valuesOf(row)[kind];
  if (!differs(now, from, to)) {
    return null;
  }
  const plan = (values: DealPlan["values"], event: DealEvent): DealPlan => ({
    row,
    values,
    events: [event],
    part: null,
    field: null,
  });
  switch (kind) {
    case "description":
      return plan({ description: to }, { kind, detail: {} });
    case "company":
      await checkLive(records.companies, to);
      if (row.project) {
        await projectFor(records, { ...row, company: { id: to } }, row.project.id);
      }
      return plan({ companyId: to }, { kind, detail: { from, to } });
    case "project": {
      const next = to === null ? null : await projectFor(records, row, to);
      return plan({ projectId: to }, { kind, detail: { from: row.project, to: next } });
    }
    case "startsOn":
    case "endsOn":
      if (!runsWell({ ...row, [kind]: to })) {
        throw new Problem("invalid");
      }
      return plan({ [kind]: to }, { kind, detail: { from, to } });
    case "stage": {
      if (row.state !== "open") {
        throw new Problem("deal_closed");
      }
      const next = await stageWith(records, to);
      return plan({ stageId: to }, { kind, detail: { from: row.stage, to: next } });
    }
    case "owner":
      await checkOwner(records, to);
      return plan({ ownerId: to }, { kind, detail: { from, to } });
    case "sentBy":
    case "mainContact":
      if (to !== null) {
        await checkLive(records.contacts, to);
      }
      return plan(kind === "sentBy" ? { sentById: to } : { mainContactId: to }, {
        kind,
        detail: { from, to },
      });
    case "name":
      return plan({ name: to }, { kind, detail: { from, to } });
    case "once":
    case "monthly":
      return plan({ [kind]: to }, { kind, detail: { from, to } });
    case "closesOn":
      return plan({ closesOn: to }, { kind, detail: { from, to } });
    case "willRenew":
      return plan({ willRenew: to }, { kind, detail: { from, to } });
    case "source":
      return plan({ source: to }, { kind, detail: { from, to } });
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
