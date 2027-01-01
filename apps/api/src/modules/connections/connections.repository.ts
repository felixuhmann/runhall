import type { Prisma, Transaction } from "@company/db";

export type Grant = Prisma.ConnectionGetPayload<object>;
export type Server = Prisma.McpServerGetPayload<object>;

const included = {
  connections: true,
  agent: { select: { id: true, actor: { select: { name: true, face: true } } } },
  plugin: { select: { id: true, name: true } },
} satisfies Prisma.McpServerInclude;
/** A server with every account of it that the acting person can see. */
export type WithAccounts = Prisma.McpServerGetPayload<{ include: typeof included }>;

export function connectionRecords(tx: Transaction, workspaceId: string) {
  const key = (id: string) => ({ workspaceId_id: { workspaceId, id } });
  /**
   * All that the acting person can see. With `agentId` those that this agent works with, and with null
   * those for every agent.
   */
  const servers = ({ agentId, ids }: { agentId?: string | null; ids?: Array<string> } = {}) =>
    tx.mcpServer.findMany({
      where: {
        workspaceId,
        ...(ids && { id: { in: ids } }),
        ...(agentId !== undefined && { OR: [{ agentId: null }, { agentId }] }),
      },
      orderBy: [{ name: "asc" }, { id: "asc" }],
      include: included,
    });
  return {
    servers,
    server: (id: string) => tx.mcpServer.findUnique({ where: key(id), include: included }),
    setPlugin: (id: string, pluginId: string) =>
      tx.mcpServer.update({ where: key(id), data: { pluginId } }),
    /** Returns false when the ID is taken, also by a server that the acting person cannot see. */
    addServer: async (data: Server) =>
      (await tx.mcpServer.createMany({ data, skipDuplicates: true })).count === 1,
    removeServer: (id: string) => tx.mcpServer.deleteMany({ where: { workspaceId, id } }),
    lock: async (id: string) => {
      const [row] = await tx.$queryRaw<
        Array<{ now: Date }>
      >`SELECT clock_timestamp() AS now FROM connection
        WHERE workspace_id = ${workspaceId}::uuid AND id = ${id}::uuid FOR UPDATE`;
      return row?.now;
    },
    save: (
      data: Prisma.ConnectionUncheckedCreateInput & { sealed: string; scopes: Array<string> },
    ) =>
      tx.connection.upsert({
        where: key(data.id),
        create: data,
        update: {
          revision: data.revision,
          label: data.label,
          sealed: data.sealed,
          scopes: data.scopes,
          catalog: data.catalog,
          checkedAt: data.checkedAt,
          startedAt: null,
        },
      }),
    remove: (id: string) => tx.connection.deleteMany({ where: { workspaceId, id } }),
    /** The accounts of one person with the servers of one agent. */
    removeOf: (userId: string, agentId: string) =>
      tx.connection.deleteMany({ where: { workspaceId, userId, server: { agentId } } }),
    update: ({ id, revision, startedAt }: Grant, data: Prisma.ConnectionUpdateManyMutationInput) =>
      tx.connection.updateMany({ where: { workspaceId, id, revision, startedAt }, data }),
    remember: async (data: Prisma.OAuthAttemptUncheckedCreateInput) => {
      await tx.oAuthAttempt.deleteMany({ where: { workspaceId, expiresAt: { lte: new Date() } } });
      await tx.oAuthAttempt.create({ data });
    },
    consume: async (digest: string) => {
      const attempt = await tx.oAuthAttempt.findUnique({
        where: { workspaceId_digest: { workspaceId, digest } },
      });
      if (!attempt) {
        return null;
      }
      const { count } = await tx.oAuthAttempt.deleteMany({ where: { workspaceId, digest } });
      return count === 1 && attempt.expiresAt > new Date() ? attempt : null;
    },
  };
}
