import { enterScope } from "@company/db";
import type { Prisma, Scope, Transaction } from "@company/db";
import type { WorkspaceEvent } from "../domain/events.ts";
import { actorFields } from "./actor-records.ts";
import { agentRecords } from "./agent-records.ts";
import { modelRecords } from "./model-records.ts";
import { pageRecords } from "./page-records.ts";
import type { Queue } from "./queue.ts";
import { readRoleRecords } from "./read-role-records.ts";
import { taskRecords } from "./task-records.ts";
import { threadReader } from "./thread-reader.ts";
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
export function workspaceRecords(
  tx: Transaction,
  scope: Scope & { workspaceId: string },
  queue: Queue,
) {
  const { workspaceId } = scope;
  return {
    pages: pageRecords(tx, workspaceId),
    readRoles: readRoleRecords(tx, workspaceId),
    models: modelRecords(tx, workspaceId),
    runs: runRecords(tx, workspaceId, queue),
    tasks: taskRecords(tx, workspaceId, queue),
    /** Stop follows only task edges. Each child may have a different reader. */
    stopAsReader: async (conversationId: string, work: () => Promise<void>) => {
      const reader = await threadReader(tx, conversationId);
      if (!reader) {
        return;
      }
      await enterScope(
        tx,
        "userId" in reader
          ? { workspaceId, userId: reader.userId, actorId: reader.signsAs ?? reader.userId }
          : { workspaceId, ...reader },
      );
      try {
        await work();
      } finally {
        await enterScope(tx, scope);
      }
    },
    agents: agentRecords(tx, workspaceId),

    /**
     * Runs `work` with the access of someone else, whose threads the acting person cannot see. Only
     * for ending what they no longer may do, and for asking what they can open.
     */
    actingAs: async <T>(who: string | { agentId: string }, work: () => Promise<T>): Promise<T> => {
      await enterScope(
        tx,
        typeof who === "string"
          ? { userId: who, workspaceId }
          : { workspaceId, agentId: who.agentId, privateTo: null },
      );
      try {
        return await work();
      } finally {
        await enterScope(tx, scope);
      }
    },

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
        select: { createdAt: true, actor: { select: actorFields } },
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

    /** Someone who returns still has the row that names them. */
    addMember: async (userId: string, role: Prisma.MembershipCreateManyInput["role"]) => {
      await tx.actor.createMany({
        data: { workspaceId, id: userId, kind: "person", userId },
        skipDuplicates: true,
      });
      return tx.membership.create({ data: { workspaceId, userId, role }, select: memberFields });
    },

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
