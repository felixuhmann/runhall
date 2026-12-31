import { fieldChange, label, relationship, uuid } from "@company/shared";
import type {
  CompanyActivity,
  CompanySummary,
  ContactActivity,
  ContactSummary,
  CreateCompanyInput,
  CreateContactInput,
} from "@company/shared";
import { z } from "zod";
import { change } from "../issues/activity.rules.ts";

const text = change(z.string().nullable());
const actor = change(uuid.nullable());
/** What can happen to a company, a contact and a deal alike. */
export const plain = [
  z.object({ kind: z.literal("name"), detail: change(z.string()) }),
  z.object({ kind: z.literal("owner"), detail: actor }),
  z.object({ kind: z.literal("owner_left"), detail: z.object({ userId: uuid }) }),
  z.object({ kind: z.literal("field"), detail: fieldChange }),
  /** `importId` tells which import to undo. */
  z.object({ kind: z.literal("imported"), detail: z.object({ importId: uuid, file: z.string() }) }),
  z.object({ kind: z.enum(["created", "trashed", "restored"]), detail: z.object({}) }),
] as const;
const plainEvent = z.discriminatedUnion("kind", plain);
type PlainEvent = z.infer<typeof plainEvent>;
/** Of the two names, the one that is gone. */
const merged = z.object({ kind: z.literal("merged"), detail: z.object({ name: z.string() }) });
/** What happened, without who did it and when. */
export type Unsigned<Line> = Line extends unknown ? Omit<Line, "by" | "at" | "thread"> : never;
type PlainChange = Extract<Unsigned<CompanyActivity>, { kind: PlainEvent["kind"] }>;

/**
 * What is kept of a change. A contact is only an ID here, so that its name goes with it. Links leave
 * nothing, because a link can be hidden.
 */
export const companyEvent = z.discriminatedUnion("kind", [
  ...plain,
  z.object({ kind: z.enum(["website", "about"]), detail: text }),
  z.object({ kind: z.literal("relationship"), detail: change(relationship) }),
  z.object({ kind: z.literal("mainContact"), detail: change(uuid.nullable()) }),
  z.object({ kind: z.literal("label"), detail: z.object({ label, added: z.boolean() }) }),
  merged,
]);
export type CompanyEvent = z.infer<typeof companyEvent>;
export const contactEvent = z.discriminatedUnion("kind", [
  ...plain,
  z.object({ kind: z.enum(["role", "phone", "link", "email"]), detail: text }),
  z.object({ kind: z.literal("company"), detail: change(uuid.nullable()) }),
  z.object({ kind: z.literal("doNotContact"), detail: change(z.boolean()) }),
  merged,
]);
export type ContactEvent = z.infer<typeof contactEvent>;

export function ownersIn(event: { kind: string; detail: unknown }): Array<string> {
  const { data } = plainEvent.safeParse(event);
  if (data?.kind === "owner") {
    return [data.detail.from, data.detail.to].filter((id) => id !== null);
  }
  return data?.kind === "owner_left" ? [data.detail.userId] : [];
}
/** The contacts that an event of a company names, and the companies that one of a contact names. */
export const customersIn = ({ kind, detail }: CompanyEvent | ContactEvent): Array<string> =>
  kind === "mainContact" || kind === "company"
    ? [detail.from, detail.to].filter((id) => id !== null)
    : [];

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

export type CompanyValues = Omit<CreateCompanyInput, "id" | "labelIds"> & {
  domain: string | null;
  mainContactId: string | null;
};
export interface CompanyRow extends CompanySummary {
  trashedAt: Date | null;
}
export type ContactValues = Omit<CreateContactInput, "id" | "company" | "emails"> & {
  companyId: string | null;
};
export interface ContactRow extends ContactSummary {
  /** Also while the company is in Trash. */
  companyId: string | null;
  isMain: boolean;
  trashedAt: Date | null;
}
