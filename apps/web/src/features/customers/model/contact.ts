import type { CompanySummary, Contact, CreateContactInput } from "@company/shared";
import { companyOfEmail } from "./company.ts";

/** Whether an earlier try, whose answer got lost, made the contact as it is asked for now. */
export const isContactAsSent = (made: Contact, sent: CreateContactInput) =>
  made.name === sent.name &&
  made.role === sent.role &&
  made.phone === sent.phone &&
  made.emails.join() === sent.emails.join() &&
  (made.owner?.userId ?? null) === sent.ownerId &&
  (made.company === null) === (sent.company.kind === "none");

/** Where a new contact works, as their address says it. `newId` is for a company nobody knows yet. */
export function workplaceOf(
  email: string,
  companies: Array<CompanySummary>,
  newId: string,
): CreateContactInput["company"] {
  const found = companyOfEmail(email, companies);
  if (found === null) {
    return { kind: "none" };
  }
  return "known" in found
    ? { kind: "known", id: found.known.id }
    : { kind: "new", id: newId, name: found.name };
}
