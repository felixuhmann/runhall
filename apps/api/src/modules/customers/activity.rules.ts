import type { CompanyActivity, ContactActivity } from "@company/shared";
import type { z } from "zod";
import type { plainEvent, CompanyEvent, ContactEvent } from "./activity.schemas.ts";

type PlainEvent = z.infer<typeof plainEvent>;
/** What happened, without who did it and when. */
export type Unsigned<Line> = Line extends unknown ? Omit<Line, "by" | "at" | "thread"> : never;
type PlainChange = Extract<Unsigned<CompanyActivity>, { kind: PlainEvent["kind"] }>;

export type Signed = Pick<CompanyActivity, "by" | "at" | "thread">;
export interface Names {
  person: (userId: string) => string;
  /** Null once it was deleted. */
  customer: (id: string) => string | null;
}

export const namesIn = ({ person, customer }: Names) => ({
  person: (userId: string | null) => (userId === null ? null : { userId, name: person(userId) }),
  customer: (id: string | null) => (id === null ? null : { id, name: customer(id) }),
});

export function toPlain({ kind, detail }: PlainEvent, names: Names): PlainChange {
  const { person } = namesIn(names);
  switch (kind) {
    case "owner":
      return { kind, from: person(detail.from), to: person(detail.to) };
    case "owner_left":
      return { kind, who: { userId: detail.userId, name: names.person(detail.userId) } };
    case "name":
      return { kind, ...detail };
    case "field":
      return { kind, ...detail };
    case "imported":
      return { kind, file: detail.file };
    default:
      return { kind };
  }
}

export function toCompanyActivity(
  { by, at, thread, ...event }: Signed & CompanyEvent,
  names: Names,
): CompanyActivity {
  const signed = { by, at, thread };
  const { customer } = namesIn(names);
  switch (event.kind) {
    case "mainContact":
      return {
        kind: event.kind,
        ...signed,
        from: customer(event.detail.from),
        to: customer(event.detail.to),
      };
    case "relationship":
      return { kind: event.kind, ...signed, ...event.detail };
    case "label":
      return { kind: event.kind, ...signed, ...event.detail };
    case "merged":
      return { kind: event.kind, ...signed, ...event.detail };
    case "website":
    case "about":
      return { kind: event.kind, ...signed, ...event.detail };
    default:
      return { ...signed, ...toPlain(event, names) };
  }
}

export function toContactActivity(
  { by, at, thread, ...event }: Signed & ContactEvent,
  names: Names,
): ContactActivity {
  const signed = { by, at, thread };
  const { customer } = namesIn(names);
  switch (event.kind) {
    case "company":
      return {
        kind: event.kind,
        ...signed,
        from: customer(event.detail.from),
        to: customer(event.detail.to),
      };
    case "merged":
      return { kind: event.kind, ...signed, ...event.detail };
    case "doNotContact":
      return { kind: event.kind, ...signed, ...event.detail };
    case "role":
    case "phone":
    case "link":
    case "email":
      return { kind: event.kind, ...signed, ...event.detail };
    default:
      return { ...signed, ...toPlain(event, names) };
  }
}
