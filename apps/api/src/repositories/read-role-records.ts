import type { Transaction } from "@company/db";

interface ReadRoleRow {
  id: string;
  name: string;
  memberIds: Array<string>;
}

/** The roles of one workspace that say what people may read, inside one transaction. */
export function readRoleRecords(tx: Transaction, workspaceId: string) {
  return {
    all: async (): Promise<Array<ReadRoleRow>> => {
      const rows = await tx.readRole.findMany({
        where: { workspaceId },
        select: { id: true, name: true, members: { select: { userId: true } } },
        orderBy: [{ name: "asc" }, { id: "asc" }],
      });
      return rows.map(({ members, ...role }) => ({
        ...role,
        memberIds: members.map(({ userId }) => userId),
      }));
    },

    save: async ({ id: roleId, name, memberIds }: ReadRoleRow) => {
      await tx.readRole.upsert({
        where: { workspaceId_id: { workspaceId, id: roleId } },
        create: { workspaceId, id: roleId, name },
        update: { name },
      });
      await tx.readRoleMember.deleteMany({
        where: { workspaceId, roleId, userId: { notIn: memberIds } },
      });
      await tx.readRoleMember.createMany({
        data: memberIds.map((userId) => ({ workspaceId, roleId, userId })),
        skipDuplicates: true,
      });
    },

    remove: (id: string) => tx.readRole.deleteMany({ where: { workspaceId, id } }),
  };
}
