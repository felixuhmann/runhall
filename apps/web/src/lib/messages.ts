import type { Page, ProblemCode, Role, Workspace, WorkspaceKind } from "@company/shared";
import { codeOf, reasonOf } from "./api.ts";

const problems: Record<ProblemCode, string> = {
  invalid: "Something here is not valid. Check it and try again.",
  unauthenticated: "You are signed out. Sign in and try again.",
  forbidden: "Your role does not allow this. Ask the owner or an admin.",
  not_found: "This is no longer available.",
  already_member: "This person is already in the workspace.",
  owner_must_stay: "The owner cannot leave or be removed. Transfer ownership first.",
  seats_full: "Every seat is taken. Remove a teammate or revoke an invitation first.",
  wrong_account: "This invitation is for a different email address.",
  mail_failed: "The email was not sent. Try again.",
  invite_only: "Only invited people can create an account here. Ask for an invitation.",
  already_registered: "This address already has an account. Sign in instead.",
  already_created:
    "An earlier try already created a workspace. You find it under Your workspaces. Create workspace now adds this one too.",
  changed_elsewhere: "Someone else saved a newer version.",
  too_many_emails: "You sent a lot of emails in the last hour. Wait a while and try again.",
};

const reasons = new Map<string, string>([
  ...Object.entries(problems),
  ["INVALID_EMAIL_OR_PASSWORD", "The email or password is wrong."],
  ["EMAIL_NOT_VERIFIED", "Confirm your email address first."],
  ["too_many_requests", "Too many attempts. Wait a minute and try again."],
]);

export function explain(error: unknown): string {
  return (
    reasons.get(reasonOf(error) ?? "") ?? "That did not work. Check your connection and try again."
  );
}

/** An invitation is saved before its email goes out, so a mail failure is only half a failure. */
export function explainInvite(error: unknown): string {
  return codeOf(error) === "mail_failed"
    ? "The invitation was saved, but the email was not sent. Send it again."
    : explain(error);
}

/** What went wrong with a draft that is still on screen. */
export function explainPage(error: unknown): string {
  switch (codeOf(error)) {
    case "not_found":
      return "This page, or the one above it, is no longer available to you. Copy your text before you leave.";
    case "already_created":
      return "An earlier try already saved this page. You find it in the page list. Save page now adds this one too.";
    case "invalid":
      return "This was not saved. The text has characters that cannot be stored, or someone you chose has left the workspace.";
    default:
      return explain(error);
  }
}

export const roleName: Record<Role, string> = { owner: "Owner", admin: "Admin", member: "Member" };

export const roleAccess: Record<Role, string> = {
  owner: "Manages people and settings, and can transfer ownership.",
  admin: "Manages people and settings.",
  member: "Works in this workspace. Cannot change people or settings.",
};

export function describeAccess(workspace: { kind: WorkspaceKind; role: Role }): string {
  return workspace.kind === "private" ? "Only you" : roleName[workspace.role];
}

const when = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" });

export function formatInstant(instant: string): string {
  return when.format(new Date(instant));
}

const names = new Intl.ListFormat("en");

/** Who can read a page. The workspace owner always can, whether or not they were chosen. */
export function describeReaders(
  access: Page["access"],
  { kind, name, owner }: Pick<Workspace, "kind" | "name" | "owner">,
): string {
  if (kind === "private") {
    return "Only you";
  }
  if (access.kind === "everyone") {
    return `Everyone at ${name}`;
  }
  const readers = new Map([...access.readers, owner].map((reader) => [reader.userId, reader.name]));
  return `Only ${names.format(readers.values())}`;
}
