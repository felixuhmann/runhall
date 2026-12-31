import { can, SEAT_LIMIT } from "@company/shared";
import type { Member, MemberRole, People, Workspace } from "@company/shared";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { enter } from "../../database/gate.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { Problem } from "../../platform/problem.ts";
import { oldestCommand } from "../computers/computer.client.ts";
import { isLive } from "./invitations.rules.ts";
import { toInvitation, withdrawInvitations } from "./invitations.service.ts";
import { roleOf } from "./workspaces.rules.ts";
import { describe } from "./workspaces.service.ts";

type MemberRow = Awaited<ReturnType<WorkspaceRecords["members"]["list"]>>[number];

const toMember = (workspace: { ownerId: string }, row: MemberRow): Member => ({
  userId: row.userId,
  name: row.user.name,
  email: row.user.email,
  role: roleOf(workspace, row),
  joinedAt: row.joinedAt.toISOString(),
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
    const now = new Date();
    const open = invitations.filter((row) => isLive(row, now));
    return {
      seats: { used: members.length + open.length, limit: SEAT_LIMIT },
      members: members.map((row) => toMember(workspace, row)),
      readRoles,
      invitations: invitations.map(toInvitation),
    };
  });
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

/** Needs either workspace lock, so that nobody named here can go in between. */
export async function checkPeople(records: WorkspaceRecords, named: Array<string>) {
  const members = new Set((await records.members.list()).map(({ userId }) => userId));
  if (!named.every((id) => members.has(id))) {
    throw new Problem("invalid");
  }
}
