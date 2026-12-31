import {
  customerName,
  day,
  dealSource,
  label,
  lostReason,
  projectName,
  uuid,
} from "@company/shared";
import type {
  CreateDealInput,
  DealActivity,
  DealChoice,
  DealSummary,
  ProjectDeal,
} from "@company/shared";
import { z } from "zod";
import { namesIn, plain, toPlain } from "../customers/activity.rules.ts";
import type { Names, Signed, Unsigned } from "../customers/activity.rules.ts";
import { change } from "../issues/activity.rules.ts";

const amount = change(z.int().nullable());
const customer = change(uuid.nullable());
const worth = { once: z.int().nullable(), monthly: z.int().nullable() };
/**
 * What is kept of a change. A company and a contact are only IDs here, so that their names go with
 * them. A stage keeps its name, because it can be deleted. An end keeps what the deal was worth, and
 * `leadId` is who got a new project to lead.
 */
export const dealEvent = z.discriminatedUnion("kind", [
  ...plain,
  z.object({ kind: z.literal("description"), detail: z.object({}) }),
  z.object({ kind: z.enum(["company", "sentBy", "mainContact"]), detail: customer }),
  z.object({ kind: z.literal("stage"), detail: change(z.string()) }),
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
      return { kind: event.kind, ...event.detail };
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
