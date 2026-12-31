import type { Transaction } from "@company/db";

interface ReadRoleRow {
  id: string;
  name: string;
  unrestricted: boolean;
  memberIds: Array<string>;
}

/** The roles of one workspace that say what people may read, inside one transaction. */
export function readRoleRecords(tx: Transaction, workspaceId: string) {
  return {
    all: async (): Promise<Array<ReadRoleRow>> => {
      const rows = await tx.readRole.findMany({
        where: { workspaceId },
        select: {
          id: true,
          name: true,
          unrestricted: true,
          members: { select: { userId: true } },
        },
        orderBy: [{ name: "asc" }, { id: "asc" }],
      });
      return rows.map(({ members, ...role }) => ({
        ...role,
        memberIds: members.map(({ userId }) => userId),
      }));
    },

    /** Those of whoever reads, and whether they read every page. */
    held: async () => {
      const [held] = await tx.$queryRaw<
        [{ roleIds: Array<string>; isUnrestricted: boolean }]
      >`SELECT ARRAY(SELECT scope_roles()) AS "roleIds", is_scope_unrestricted() AS "isUnrestricted"`;
      return held;
    },

    save: async ({ id: roleId, name, unrestricted, memberIds }: ReadRoleRow) => {
      await tx.readRole.upsert({
        where: { workspaceId_id: { workspaceId, id: roleId } },
        create: { workspaceId, id: roleId, name, unrestricted },
        update: { name, unrestricted },
      });
      await tx.readRoleMember.deleteMany({
        where: { workspaceId, roleId, userId: { notIn: memberIds } },
      });
      await tx.readRoleMember.createMany({
        data: memberIds.map((userId) => ({ workspaceId, roleId, userId })),
        skipDuplicates: true,
      });
    },

    /** The names of the agents that read with a role or are edited by it. */
    agentsWith: async (id: string) => {
      const held = await tx.agentRole.findMany({
        where: { workspaceId, roleId: id },
        select: { agent: { select: { actor: { select: { name: true } } } } },
        distinct: ["agentId"],
      });
      return held.map(({ agent }) => agent.actor.name ?? "").toSorted();
    },

    /** Fails while an agent has the role. */
    remove: (id: string) => tx.readRole.deleteMany({ where: { workspaceId, id } }),
  };
}
