import type { Prisma, Transaction } from "@company/db";
import type { WorkspaceEvent } from "../domain/events.ts";
import { modelRecords } from "./model-records.ts";
import { pageRecords } from "./page-records.ts";
import type { Queue } from "./queue.ts";
import { readRoleRecords } from "./read-role-records.ts";
import { runRecords } from "./run-records.ts";

export type WorkspaceRecords = ReturnType<typeof workspaceRecords>;

const memberFields = {
  userId: true,
  role: true,
  joinedAt: true,
  user: { select: { name: true, email: true } },
} satisfies Prisma.MembershipSelect;

const invitationFields = {
  id: true,
  email: true,
  role: true,
  expiresAt: true,
} satisfies Prisma.InvitationSelect;

/**
 * One workspace's rows inside one transaction. Row-level security also shows a person their
 * memberships elsewhere, so every query here names the workspace.
 */
export function workspaceRecords(tx: Transaction, workspaceId: string, queue: Queue) {
  return {
    pages: pageRecords(tx, workspaceId),
    readRoles: readRoleRecords(tx, workspaceId),
    models: modelRecords(tx, workspaceId),
    runs: runRecords(tx, workspaceId, queue),

    /** Holds until the transaction ends. Queries after it see what the previous holder committed. */
    lock: async () => {
      await tx.$queryRaw`SELECT 1 FROM "workspace" WHERE "id" = ${workspaceId}::uuid FOR UPDATE`;
    },

    /** Several can hold this at once, but none while someone holds `lock`. */
    lockShared: async () => {
      await tx.$queryRaw`SELECT 1 FROM "workspace" WHERE "id" = ${workspaceId}::uuid FOR SHARE`;
    },

    workspace: () =>
      tx.workspace.findUnique({
        where: { id: workspaceId },
        select: {
          id: true,
          name: true,
          timeZone: true,
          ownerId: true,
          owner: { select: { user: { select: { name: true } } } },
        },
      }),

    lastEdit: () =>
      tx.workspaceEvent.findFirst({
        where: { workspaceId, kind: "workspace.edited" satisfies WorkspaceEvent["kind"] },
        select: { createdAt: true, actor: { select: { name: true } } },
        orderBy: { createdAt: "desc" },
      }),

    /** Returns false when the ID is taken. */
    create: async (
      ownerId: string,
      workspace: Pick<Prisma.WorkspaceCreateManyInput, "name" | "timeZone">,
    ) => {
      const { count } = await tx.workspace.createMany({
        data: { id: workspaceId, ownerId, ...workspace },
        skipDuplicates: true,
      });
      return count === 1;
    },

    edit: (values: { name?: string; timeZone?: string; ownerId?: string }) =>
      tx.workspace.updateMany({ where: { id: workspaceId }, data: values }),

    /** Takes everything in the workspace with it. */
    remove: () => tx.workspace.deleteMany({ where: { id: workspaceId } }),

    members: () =>
      tx.membership.findMany({
        where: { workspaceId },
        select: memberFields,
        orderBy: { joinedAt: "asc" },
      }),

    member: (userId: string) =>
      tx.membership.findUnique({
        where: { workspaceId_userId: { workspaceId, userId } },
        select: memberFields,
      }),

    memberByEmail: (email: string) =>
      tx.membership.findFirst({
        where: { workspaceId, user: { email } },
        select: { userId: true },
      }),

    addMember: (userId: string, role: Prisma.MembershipCreateManyInput["role"]) =>
      tx.membership.create({ data: { workspaceId, userId, role }, select: memberFields }),

    setRole: (userId: string, role: Prisma.MembershipCreateManyInput["role"]) =>
      tx.membership.update({
        where: { workspaceId_userId: { workspaceId, userId } },
        data: { role },
        select: memberFields,
      }),

    removeMember: (userId: string) => tx.membership.deleteMany({ where: { workspaceId, userId } }),

    invitations: () =>
      tx.invitation.findMany({
        where: { workspaceId },
        select: invitationFields,
        orderBy: { createdAt: "asc" },
      }),

    invitationsFrom: (invitedBy: string) =>
      tx.invitation.findMany({ where: { workspaceId, invitedBy }, select: invitationFields }),

    invitation: (key: { id: string } | { tokenHash: string }) =>
      tx.invitation.findFirst({ where: { workspaceId, ...key }, select: invitationFields }),

    saveInvitation: (
      invitation: Pick<
        Prisma.InvitationCreateManyInput,
        "email" | "role" | "tokenHash" | "expiresAt" | "invitedBy"
      >,
    ) => {
      const { email, ...rotated } = invitation;
      return tx.invitation.upsert({
        where: { workspaceId_email: { workspaceId, email } },
        create: { workspaceId, ...invitation },
        update: rotated,
        select: invitationFields,
      });
    },

    removeInvitation: (id: string) => tx.invitation.deleteMany({ where: { workspaceId, id } }),

    /** Stamped here because the transaction may have started long before it got the lock. */
    record: (actorId: string, event: WorkspaceEvent) =>
      tx.workspaceEvent.create({
        data: { workspaceId, actorId, createdAt: new Date(), ...event },
        select: { id: true },
      }),
  };
}
