import {
  customerName,
  day,
  dealSource,
  label,
  lostReason,
  projectName,
  uuid,
  PAGE_BODY_LENGTH,
  closing,
  currency,
  dealFilter,
  dealOrder,
  dealState,
  issueStatus,
  lastContact,
  renewalWhen,
  searchInput,
} from "@company/shared";
import type {
  CreateDealInput,
  DealActivity,
  DealChoice,
  DealSummary,
  ProjectDeal,
} from "@company/shared";
import { z } from "zod";
import { change } from "../../platform/stored-json.ts";
import { namesIn, toPlain } from "../customers/activity.rules.ts";
import type { Names, Signed, Unsigned } from "../customers/activity.rules.ts";
import { plain } from "../customers/activity.schemas.ts";
import { olderActivity, toldActivity } from "../sales-activity/sales-activity.schemas.ts";
import { givenFilters, ownFields, ownValues } from "../sales-fields/sales-fields.schemas.ts";

const amount = change(z.int().nullable());
const customer = change(uuid.nullable());
const stage = z.object({ id: uuid, name: z.string() });
const worth = { once: z.int().nullable(), monthly: z.int().nullable() };
/**
 * What is kept of a change. A company and a contact are only IDs here, so that their names go with
 * them. A stage keeps its name too, because it can be deleted. An end keeps what the deal was worth, and
 * `leadId` is who got a new project to lead.
 */
export const dealEvent = z.discriminatedUnion("kind", [
  ...plain,
  z.object({ kind: z.literal("description"), detail: z.object({}) }),
  z.object({ kind: z.enum(["company", "sentBy", "mainContact"]), detail: customer }),
  z.object({ kind: z.literal("stage"), detail: change(stage) }),
  z.object({ kind: z.enum(["once", "monthly"]), detail: amount }),
  z.object({ kind: z.enum(["closesOn", "startsOn", "endsOn"]), detail: change(day.nullable()) }),
  z.object({
    kind: z.literal("won"),
    detail: z.object({
      on: day,
      ...worth,
      startsOn: day.nullable(),
      endsOn: day.nullable(),
      project: projectName.nullable(),
      leadId: uuid.nullable(),
    }),
  }),
  z.object({
    kind: z.literal("lost"),
    detail: z.object({ on: day, ...worth, reason: lostReason, note: z.string().nullable() }),
  }),
  z.object({ kind: z.literal("reopened"), detail: z.object({}) }),
  z.object({ kind: z.literal("project"), detail: change(projectName.nullable()) }),
  z.object({ kind: z.literal("renewal"), detail: z.object({ deal: customerName }) }),
  z.object({ kind: z.literal("willRenew"), detail: change(z.boolean()) }),
  z.object({ kind: z.literal("source"), detail: change(dealSource.nullable()) }),
  z.object({
    kind: z.literal("contact"),
    detail: z.object({ contactId: uuid, added: z.boolean() }),
  }),
  z.object({ kind: z.literal("label"), detail: z.object({ label, added: z.boolean() }) }),
]);
export type DealEvent = z.infer<typeof dealEvent>;

/** The companies and contacts that an event names. */
export function customersOf({ kind, detail }: DealEvent): Array<string> {
  switch (kind) {
    case "company":
    case "sentBy":
    case "mainContact":
      return [detail.from, detail.to].filter((id) => id !== null);
    case "contact":
      return [detail.contactId];
    default:
      return [];
  }
}

export type DealChange = Unsigned<DealActivity>;
export function toDealChange(event: DealEvent, names: Names): DealChange {
  const { customer: named } = namesIn(names);
  switch (event.kind) {
    case "company":
    case "sentBy":
    case "mainContact":
      return { kind: event.kind, from: named(event.detail.from), to: named(event.detail.to) };
    case "contact": {
      const { contactId: id, added } = event.detail;
      return { kind: event.kind, contact: { id, name: names.customer(id) }, added };
    }
    case "once":
    case "monthly":
      return { kind: event.kind, ...event.detail };
    case "stage":
      return { kind: event.kind, from: event.detail.from.name, to: event.detail.to.name };
    case "closesOn":
    case "startsOn":
    case "endsOn":
      return { kind: event.kind, ...event.detail };
    case "won": {
      const { leadId: _, ...detail } = event.detail;
      return { kind: event.kind, ...detail };
    }
    case "lost":
      return { kind: event.kind, ...event.detail };
    case "project":
      return { kind: event.kind, ...event.detail };
    case "renewal":
      return { kind: event.kind, ...event.detail };
    case "willRenew":
      return { kind: event.kind, to: event.detail.to };
    case "reopened":
      return { kind: event.kind };
    case "source":
      return { kind: event.kind, ...event.detail };
    case "label":
      return { kind: event.kind, ...event.detail };
    case "description":
      return { kind: event.kind };
    default:
      return toPlain(event, names);
  }
}
export const toDealActivity = (
  { by, at, thread, ...event }: Signed & DealEvent,
  names: Names,
): DealActivity => ({ by, at, thread, ...toDealChange(event, names) });

/** What an issue says about a deal. */
export type ChosenDeal = DealChoice;
/** What a project says about one. */
export type DealBehind = ProjectDeal;
export type DealValues = Omit<CreateDealInput, "id" | "contactIds" | "labelIds"> & {
  mainContactId: string | null;
  projectId: string | null;
  renewsId: string | null;
} & Pick<
    DealSummary,
    | "state"
    | "closedOn"
    | "lostReason"
    | "lostNote"
    | "startsOn"
    | "endsOn"
    | "willRenew"
    | "addedOn"
  >;
export interface DealRow extends DealSummary {
  description: string;
  trashedAt: Date | null;
}

/** Amounts are in the currency itself, such as 1800.5, because that is how a model reads them. */
const amountForModel = z.number().nullable();
export const aDeal = customerName.extend({
  kind: z.literal("deal"),
  customer: customerName,
  stage: z.string(),
  owner: z.string().nullable(),
  once: amountForModel,
  monthly: amountForModel,
  currency,
  closesOn: z.string().nullable(),
  state: dealState,
  /** The day on which it was won or lost. */
  closedOn: z.string().nullable(),
  lostReason: lostReason.nullable(),
  lostNote: z.string().nullable(),
  startsOn: z.string().nullable(),
  endsOn: z.string().nullable(),
  project: customerName.nullable(),
  /** The deal that it carries on, and the one that carries it on. */
  renews: customerName.nullable(),
  renewal: closing.renewal,
  willRenew: z.boolean(),
  addedOn: z.string(),
  source: dealSource.nullable(),
  sentBy: customerName.nullable(),
  mainContact: customerName.nullable(),
  labels: z.array(z.string()),
  lastContact: lastContact.nullable(),
  fields: ownValues,
  /** The open ones, first the one that is due first. */
  followUps: z.array(
    z.object({
      key: z.string(),
      title: z.string(),
      status: issueStatus,
      assignee: z.string().nullable(),
      due: z.string().nullable(),
    }),
  ),
});
export type FoundDeal = z.infer<typeof aDeal>;

export const findDealsTool = {
  /** The filter that people have, with names in place of most IDs. */
  input: z.object({
    words: searchInput.shape.query.optional(),
    state: dealFilter.shape.state.optional(),
    renewal: z.array(renewalWhen).optional(),
    owner: z.array(z.string()).optional(),
    stage: z.array(z.string()).optional(),
    customer: z.array(z.string()).optional(),
    source: dealFilter.shape.source.optional(),
    label: z.array(z.string()).optional(),
    closes: dealFilter.shape.closes.optional(),
    closed: dealFilter.shape.closed.optional(),
    lostReason: dealFilter.shape.lostReason.optional(),
    followUp: dealFilter.shape.followUp.optional(),
    fields: givenFilters.optional(),
    order: dealOrder.optional(),
    orderField: z.string().optional(),
  }),
  output: z.object({
    /** How many fit, also those that are not here. */
    total: z.int(),
    /** Of all that fit. */
    sum: z.object({ once: z.number(), monthly: z.number(), currency }),
    /** All there are, from left to right. */
    stages: z.array(z.string()),
    /** What the team wants to know about every deal. */
    ownFields,
    deals: z.array(aDeal),
  }),
};
export const readDealTool = {
  input: z.object({
    id: z.string(),
    from: z.int().min(0).max(PAGE_BODY_LENGTH).optional(),
    olderActivity,
  }),
  output: aDeal.extend({
    ownFields,
    text: z.string(),
    more: z.string().optional(),
    contacts: z.array(
      customerName.extend({
        role: z.string().nullable(),
        company: customerName.nullable(),
        emails: z.array(z.string()),
        doNotContact: z.boolean(),
      }),
    ),
    links: z.array(
      z.union([
        /** `id` is of the link. */
        z.object({ id: z.string(), title: z.string(), pageId: z.string() }),
        z.object({ id: z.string(), title: z.string(), url: z.string() }),
      ]),
    ),
    ...toldActivity,
  }),
};
