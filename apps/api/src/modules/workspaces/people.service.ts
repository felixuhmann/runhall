import { can, personBudget, SEAT_LIMIT } from "@company/shared";
import type {
  Budget,
  Invitation,
  Member,
  MemberRole,
  People,
  PersonBudget,
  Workspace,
} from "@company/shared";
import { roleOf } from "./workspaces.rules.ts";
import { INVITATION_DAYS, invitationExpiry, isLive } from "./invitations.rules.ts";
import { hashToken, newToken } from "../../platform/token.ts";
import { invitationEmail } from "../accounts/emails.text.tsx";
import type { WorkspaceRecords } from "../../database/records.ts";
import { enter } from "../../database/gate.ts";
import type { Entry } from "../../database/gate.ts";
import { deliver, plain } from "../../platform/mail.ts";
import { oldestCommand } from "../computers/computer.client.ts";
import { Problem } from "../../platform/problem.ts";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { describe } from "./workspaces.service.ts";

type MemberRow = Awaited<ReturnType<WorkspaceRecords["members"]>>[number];
type InvitationRow = Awaited<ReturnType<WorkspaceRecords["invitations"]>>[number];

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
    const members = await records.members();
    const invitations = await records.invitations();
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
  for (const { id, email } of await records.invitationsFrom(senderId)) {
    await records.removeInvitation(id);
    await records.record(actor.id, {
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
      const member = await records.member(target.userId);
      if (!member) {
        throw new Problem("not_found");
      }
      if (member.userId === workspace.ownerId) {
        throw new Problem("owner_must_stay");
      }
      if (member.role === role) {
        return toMember(workspace, member);
      }
      const changed = await records.setRole(member.userId, role);
      await records.record(actor.id, {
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

async function budgetOf({ records, workspace }: Entry, userId: string): Promise<PersonBudget> {
  const { models } = records;
  const connections = await records.actingAs(workspace.ownerId, () => models.connections());
  return personBudget.parse({
    budget: await models.budgetOf(userId),
    used: await models.usedBy(userId),
    unpriced: connections.flatMap((connection) =>
      connection.models
        .filter(({ reportsCost }) => !reportsCost)
        .map(({ name }) => ({ provider: connection.name, model: name })),
    ),
  });
}

export function readBudget(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, userId }: { workspaceId: string; userId: string },
): Promise<PersonBudget> {
  return enter(database, { userId: actor.id, workspaceId }, async (entry) => {
    if (userId !== actor.id && !can(entry.role, "people.manage")) {
      throw new Problem("forbidden");
    }
    if (!(await entry.records.member(userId))) {
      throw new Problem("not_found");
    }
    return budgetOf(entry, userId);
  });
}

export function setPersonBudget(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, userId }: { workspaceId: string; userId: string },
  budget: Budget | null,
): Promise<PersonBudget> {
  return enter(
    database,
    { userId: actor.id, workspaceId, action: "people.manage", lock: true },
    async (entry) => {
      const { records } = entry;
      if (!(await records.member(userId))) {
        throw new Problem("not_found");
      }
      await records.models.setBudgetOf(userId, budget);
      await records.record(actor.id, {
        kind: "member.budget_changed",
        detail: { userId, isOn: budget !== null },
      });
      return budgetOf(entry, userId);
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
        await records.runs.clearNotes(null);
        await records.computers.endCommands({ privateTo: target.userId }, oldestCommand());
      });
      await records.issues.unassign(target.userId);
      await records.projects.releaseLead(target.userId);
      await records.companies.releaseOwner(target.userId);
      await records.contacts.releaseOwner(target.userId);
      await records.deals.releaseOwner(target.userId);
      const { count } = await records.removeMember(target.userId);
      if (count === 0) {
        throw new Problem("not_found");
      }
      await records.record(actor.id, {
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
      const next = await records.member(target.userId);
      if (!next) {
        throw new Problem("not_found");
      }
      if (next.userId === actor.id) {
        return describe(entry);
      }
      await records.setRole(next.userId, "admin");
      await records.edit({ ownerId: next.userId });
      await records.record(actor.id, {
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
      const member = await records.member(target.userId);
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
      const members = await records.members();
      if (members.some(({ user }) => user.email === email)) {
        throw new Problem("already_member");
      }
      const others = (await records.invitations()).filter(
        (row) => isLive(row) && row.email !== email,
      );
      if (members.length + others.length >= SEAT_LIMIT) {
        throw new Problem("seats_full");
      }
      const saved = await records.saveInvitation({
        email,
        role,
        tokenHash: hashToken(token),
        invitedBy: actor.id,
        expiresAt: invitationExpiry(),
      });
      await records.record(actor.id, {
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
    const invitation = await records.invitation({ id: invitationId });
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
      const invitation = await records.invitation({ id: invitationId });
      if (!invitation) {
        throw new Problem("not_found");
      }
      await records.removeInvitation(invitation.id);
      await records.record(actor.id, {
        kind: "invitation.revoked",
        detail: { invitationId: invitation.id, email: invitation.email },
      });
      return null;
    },
  );
}
