import { SEAT_LIMIT } from "@company/shared";
import type { Invitation, MemberRole } from "@company/shared";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { enter } from "../../database/gate.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { deliver, plain } from "../../platform/mail.ts";
import { Problem } from "../../platform/problem.ts";
import { hashToken, newToken } from "../../platform/token.ts";
import { invitationEmail } from "../accounts/emails.text.tsx";
import { INVITATION_DAYS, invitationExpiry, isLive } from "./invitations.rules.ts";

type InvitationRow = Awaited<ReturnType<WorkspaceRecords["invitations"]["list"]>>[number];

export const toInvitation = (row: InvitationRow): Invitation => ({
  id: row.id,
  email: row.email,
  role: row.role,
  status: isLive(row, new Date()) ? "pending" : "expired",
  expiresAt: row.expiresAt.toISOString(),
});

/** Someone who can no longer invite must not have a way back in, so their open invitations end too. */
export async function withdrawInvitations(
  records: WorkspaceRecords,
  actor: Actor,
  senderId: string,
) {
  for (const { id, email } of await records.invitations.from(senderId)) {
    await records.invitations.remove(id);
    await records.workspaces.record(actor.id, {
      kind: "invitation.revoked",
      detail: { invitationId: id, email },
    });
  }
}

/** Saves an invitation with a new link and emails it. An address has at most one, so it replaces. */
async function sendInvitation(
  { database, mailer, baseUrl }: Runtime,
  actor: Actor,
  workspaceId: string,
  choose: (records: WorkspaceRecords) => Promise<{ email: string; role: MemberRole }>,
): Promise<Invitation> {
  const token = newToken();
  const { invitation, workspace } = await enter(
    database,
    { userId: actor.id, workspaceId, action: "people.manage", lock: true },
    async (entry) => {
      const { records } = entry;
      const { email, role } = await choose(records);
      const members = await records.members.list();
      if (members.some(({ user }) => user.email === email)) {
        throw new Problem("already_member");
      }
      const now = new Date();
      const others = (await records.invitations.list()).filter(
        (row) => isLive(row, now) && row.email !== email,
      );
      if (members.length + others.length >= SEAT_LIMIT) {
        throw new Problem("seats_full");
      }
      const saved = await records.invitations.save({
        email,
        role,
        tokenHash: hashToken(token),
        invitedBy: actor.id,
        expiresAt: invitationExpiry(now),
      });
      await records.workspaces.record(actor.id, {
        kind: "invitation.sent",
        detail: { invitationId: saved.id, email: saved.email, role: saved.role },
      });
      return { invitation: saved, workspace: entry.workspace };
    },
  );
  await deliver(
    mailer,
    invitation.email,
    invitationEmail({
      inviter: plain(actor.name),
      workspace: plain(workspace.name),
      role: invitation.role,
      email: invitation.email,
      days: INVITATION_DAYS,
      url: [baseUrl, "join", workspace.id, token].join("/"),
    }),
  );
  return toInvitation(invitation);
}

export const invite = (
  runtime: Runtime,
  actor: Actor,
  workspaceId: string,
  input: { email: string; role: MemberRole },
) => sendInvitation(runtime, actor, workspaceId, () => Promise.resolve(input));

/** Reads the role from the stored invitation. The caller's screen may show an older one. */
export const resendInvitation = (
  runtime: Runtime,
  actor: Actor,
  workspaceId: string,
  invitationId: string,
) =>
  sendInvitation(runtime, actor, workspaceId, async (records) => {
    const invitation = await records.invitations.find({ id: invitationId });
    if (!invitation) {
      throw new Problem("not_found");
    }
    return invitation;
  });

export function revokeInvitation(
  { database }: Runtime,
  actor: Actor,
  workspaceId: string,
  invitationId: string,
): Promise<null> {
  return enter(
    database,
    { userId: actor.id, workspaceId, action: "people.manage", lock: true },
    async ({ records }) => {
      const invitation = await records.invitations.find({ id: invitationId });
      if (!invitation) {
        throw new Problem("not_found");
      }
      await records.invitations.remove(invitation.id);
      await records.workspaces.record(actor.id, {
        kind: "invitation.revoked",
        detail: { invitationId: invitation.id, email: invitation.email },
      });
      return null;
    },
  );
}
