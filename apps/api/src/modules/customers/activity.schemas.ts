import { fieldChange, label, relationship, uuid } from "@company/shared";
import type {
  CompanySummary,
  ContactSummary,
  CreateCompanyInput,
  CreateContactInput,
} from "@company/shared";
import { z } from "zod";
import { change } from "../../platform/stored-json.ts";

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
export const plainEvent = z.discriminatedUnion("kind", plain);
/** Of the two names, the one that is gone. */
const merged = z.object({ kind: z.literal("merged"), detail: z.object({ name: z.string() }) });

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
