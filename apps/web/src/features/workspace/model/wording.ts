import type { Role } from "@company/shared";
import { explain } from "@/lib/api/explain";
import { codeOf } from "@/lib/api/refusal";

/** An invitation is saved before its email goes out, so a mail failure is only half a failure. */
export function explainInvite(error: unknown): string {
  return codeOf(error) === "mail_failed"
    ? "The invitation was saved, but the email was not sent. Send it again."
    : explain(error);
}

export const roleName: Record<Role, string> = { owner: "Owner", admin: "Admin", member: "Member" };

export const roleAccess: Record<Role, string> = {
  owner: "Manages people and settings, and can transfer ownership.",
  admin: "Manages people and settings.",
  member: "Works in this workspace. Cannot change people or settings.",
};
