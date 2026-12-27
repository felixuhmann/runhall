import type { Prisma, Transaction } from "@company/db";

export type Grant = Prisma.ConnectionGetPayload<object>;
export type Server = Prisma.ToolServerGetPayload<object>;

export function connectionRecords(tx: Transaction, workspaceId: string) {
  const key = (id: string) => ({ workspaceId_id: { workspaceId, id } });
  const servers = (ids?: Array<string>) =>
    tx.toolServer.findMany({
      where: { workspaceId, ...(ids && { id: { in: ids } }) },
      orderBy: { name: "asc" },
      include: { connections: true },
    });
  return {
    servers,
    /** Report only names. A revoked agent account still takes precedence over a workspace default. */
    connectedNames: async () => {
      const rows = await tx.$queryRaw<Array<{ name: string }>>`
        SELECT DISTINCT name FROM (
          SELECT DISTINCT ON (s.id) s.name, c.sealed IS NOT NULL AS ready
          FROM tool_server s JOIN connection c ON c.workspace_id=s.workspace_id AND c.server_id=s.id
          WHERE s.workspace_id=${workspaceId}::uuid AND
            CASE WHEN scope_agent() IS NULL THEN c.user_id=scope_user()
            ELSE c.user_id IS NULL AND (c.agent_id=scope_agent() OR c.agent_id IS NULL) END
          ORDER BY s.id,c.agent_id NULLS LAST
        ) accounts WHERE ready`;
      return rows.map(({ name }) => name);
    },
    server: (id: string) =>
      tx.toolServer.findUnique({ where: key(id), include: { connections: true } }),
    pluginServers: () => tx.toolServer.findMany({ where: { workspaceId } }),
    setPlugin: (id: string, plugin: string, origin: string) =>
      tx.toolServer.update({ where: key(id), data: { plugin, origin } }),
    addServer: (data: Server) => tx.toolServer.create({ data }),
    removeServer: (id: string) => tx.toolServer.deleteMany({ where: { workspaceId, id } }),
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
