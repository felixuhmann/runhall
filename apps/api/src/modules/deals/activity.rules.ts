import type { DealActivity } from "@company/shared";
import { namesIn, toPlain } from "../customers/activity.rules.ts";
import type { Names, Signed, Unsigned } from "../customers/activity.rules.ts";
import type { DealEvent } from "./deals.schemas.ts";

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
