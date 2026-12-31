import type { Contact, CreateContactInput } from "@company/shared";

export const isContactAsSent = (made: Contact, sent: CreateContactInput) =>
  made.name === sent.name &&
  made.role === sent.role &&
  made.phone === sent.phone &&
  made.emails.join() === sent.emails.join() &&
  (made.owner?.userId ?? null) === sent.ownerId &&
  (made.company === null) === (sent.company.kind === "none");
