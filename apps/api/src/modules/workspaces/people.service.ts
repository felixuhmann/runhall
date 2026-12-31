import { can, SEAT_LIMIT } from "@company/shared";
import type { Invitation, Member, MemberRole, People, Workspace } from "@company/shared";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { enter } from "../../database/gate.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { deliver, plain } from "../../platform/mail.ts";
import { Problem } from "../../platform/problem.ts";
import { hashToken, newToken } from "../../platform/token.ts";
import { invitationEmail } from "../accounts/emails.text.tsx";
import { oldestCommand } from "../computers/computer.client.ts";
import { INVITATION_DAYS, invitationExpiry, isLive } from "./invitations.rules.ts";
import { roleOf } from "./workspaces.rules.ts";
import { describe } from "./workspaces.service.ts";

type MemberRow = Awaited<ReturnType<WorkspaceRecords["members"]["list"]>>[number];
type InvitationRow = Awaited<ReturnType<WorkspaceRecords["invitations"]["list"]>>[number];

const toMember = (workspace: { ownerId: string }, row: MemberRow): Member => ({
  userId: row.userId,
  name: row.user.name,
  email: row.user.email,
  role: roleOf(workspace, row),
  joinedAt: row.joinedAt.toISOString(),
});

const toInvitation = (row: InvitationRow): Invitation => ({
  id: row.id,
  email: row.email,
  role: row.role,
  status: isLive(row) ? "pending" : "expired",
  expiresAt: row.expiresAt.toISOString(),
});

export function listPeople(
  { database }: Runtime,
  actor: Actor,
  workspaceId: string,
): Promise<People> {
  return enter(database, { userId: actor.id, workspaceId }, async ({ records, workspace }) => {
    const members = await records.members.list();
    const invitations = await records.invitations.list();
    const readRoles = await records.readRoles.all();
    return {
      seats: { used: members.length + invitations.filter(isLive).length, limit: SEAT_LIMIT },
      members: members.map((row) => toMember(workspace, row)),
      readRoles,
      invitations: invitations.map(toInvitation),
    };
  });
}

/** Someone who can no longer invite must not have a way back in, so their open invitations end too. */
async function withdrawInvitations(records: WorkspaceRecords, actor: Actor, senderId: string) {
  for (const { id, email } of await records.invitations.from(senderId)) {
    await records.invitations.remove(id);
    await records.workspaces.record(actor.id, {
      kind: "invitation.revoked",
      detail: { invitationId: id, email },
    });
  }
}

export function changeRole(
  { database }: Runtime,
  actor: Actor,
  target: { workspaceId: string; userId: string },
  role: MemberRole,
): Promise<Member> {
  return enter(
    database,
    { userId: actor.id, workspaceId: target.workspaceId, action: "people.manage", lock: true },
    async ({ records, workspace }) => {
      const member = await records.members.find(target.userId);
      if (!member) {
        throw new Problem("not_found");
      }
      if (member.userId === workspace.ownerId) {
        throw new Problem("owner_must_stay");
      }
      if (member.role === role) {
        return toMember(workspace, member);
      }
      const changed = await records.members.setRole(member.userId, role);
      await records.workspaces.record(actor.id, {
        kind: "member.role_changed",
        detail: { userId: member.userId, from: member.role, to: role },
      });
      if (role === "member") {
        await withdrawInvitations(records, actor, member.userId);
      }
      return toMember(workspace, changed);
    },
  );
}

export function removeMember(
  { database }: Runtime,
  actor: Actor,
  target: { workspaceId: string; userId: string },
): Promise<null> {
  return enter(
    database,
    { userId: actor.id, workspaceId: target.workspaceId, lock: true },
    async ({ records, workspace, role }) => {
      if (target.userId !== actor.id && !can(role, "people.manage")) {
        throw new Problem("forbidden");
      }
      if (target.userId === workspace.ownerId) {
        throw new Problem("owner_must_stay");
      }
      await withdrawInvitations(records, actor, target.userId);
      // Their notes end with the membership. If they come back, no thread knows them either.
      await records.actingAs(target.userId, async () => {
        await records.events.clearNotes(null);
        await records.computers.endCommands({ privateTo: target.userId }, oldestCommand());
      });
      await records.issues.unassign(target.userId);
      await records.projects.releaseLead(target.userId);
      await records.companies.releaseOwner(target.userId);
      await records.contacts.releaseOwner(target.userId);
      await records.deals.releaseOwner(target.userId);
      const { count } = await records.members.remove(target.userId);
      if (count === 0) {
        throw new Problem("not_found");
      }
      await records.workspaces.record(actor.id, {
        kind: "member.removed",
        detail: { userId: target.userId },
      });
      return null;
    },
  );
}

export function transferOwnership(
  { database }: Runtime,
  actor: Actor,
  target: { workspaceId: string; userId: string },
): Promise<Workspace> {
  return enter(
    database,
    { userId: actor.id, workspaceId: target.workspaceId, action: "workspace.transfer", lock: true },
    async (entry) => {
      const { records } = entry;
      const next = await records.members.find(target.userId);
      if (!next) {
        throw new Problem("not_found");
      }
      if (next.userId === actor.id) {
        return describe(entry);
      }
      await records.members.setRole(next.userId, "admin");
      await records.workspaces.edit({ ownerId: next.userId });
      await records.workspaces.record(actor.id, {
        kind: "ownership.transferred",
        detail: { from: actor.id, to: next.userId },
      });
      return describe({
        records,
        workspace: {
          ...entry.workspace,
          ownerId: next.userId,
          owner: { user: { name: next.user.name } },
        },
        role: "admin",
      });
    },
  );
}

export async function sendPasswordReset(
  { database, auth }: Runtime,
  actor: Actor,
  target: { workspaceId: string; userId: string },
): Promise<null> {
  const user = await enter(
    database,
    { userId: actor.id, workspaceId: target.workspaceId, action: "people.manage" },
    async ({ records }) => {
      const member = await records.members.find(target.userId);
      if (!member) {
        throw new Problem("not_found");
      }
      return { id: member.userId, email: member.user.email };
    },
  );
  await auth.sendPasswordReset(user);
  return null;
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
      const others = (await records.invitations.list()).filter(
        (row) => isLive(row) && row.email !== email,
      );
      if (members.length + others.length >= SEAT_LIMIT) {
        throw new Problem("seats_full");
      }
      const saved = await records.invitations.save({
        email,
        role,
        tokenHash: hashToken(token),
        invitedBy: actor.id,
        expiresAt: invitationExpiry(),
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

/** Needs either workspace lock, so that nobody named here can go in between. */
export async function checkPeople(records: WorkspaceRecords, named: Array<string>) {
  const members = new Set((await records.members.list()).map(({ userId }) => userId));
  if (!named.every((id) => members.has(id))) {
    throw new Problem("invalid");
  }
}
