import { inScope } from "@company/db";
import type { Database, Prisma, Transaction } from "@company/db";

const memberFields = {
  userId: true,
  role: true,
  joinedAt: true,
  user: { select: { name: true, email: true } },
} satisfies Prisma.MembershipSelect;

/**
 * Who is in the workspace. Row-level security also shows a person their memberships elsewhere, so every
 * query names it.
 */
export function memberRecords(tx: Transaction, workspaceId: string) {
  return {
    /** The name of a person and their time zone, or that of the workspace while they have none. */
    clockOf: async (userId: string) => {
      const [found] = await tx.$queryRaw<[{ person: string; timeZone: string }]>`
        SELECT u."name" AS "person", coalesce(u."time_zone", w."time_zone") AS "timeZone"
        FROM "user" u, "workspace" w
        WHERE u."id" = ${userId}::uuid AND w."id" = ${workspaceId}::uuid`;
      return found;
    },

    list: () =>
      tx.membership.findMany({
        where: { workspaceId },
        select: memberFields,
        orderBy: { joinedAt: "asc" },
      }),

    find: (userId: string) =>
      tx.membership.findUnique({
        where: { workspaceId_userId: { workspaceId, userId } },
        select: memberFields,
      }),

    /** Someone who returns still has the row that names them. */
    add: async (userId: string, role: Prisma.MembershipCreateManyInput["role"]) => {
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

    remove: (userId: string) => tx.membership.deleteMany({ where: { workspaceId, userId } }),
  };
}

/** What someone needs before they choose a workspace. */
export function membershipLookups(db: Database) {
  return {
    of: (userId: string) =>
      inScope(db, { userId }, (tx) =>
        tx.membership.findMany({
          where: { userId },
          select: {
            userId: true,
            role: true,
            workspace: { select: { id: true, name: true, ownerId: true } },
          },
          orderBy: { joinedAt: "asc" },
        }),
      ),
  };
}
