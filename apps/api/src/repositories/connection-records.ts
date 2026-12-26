import { enterScope } from "@company/db";
import type { Prisma, Scope, Transaction } from "@company/db";

export type Grant = Prisma.ConnectionGetPayload<object>;
export type Server = Prisma.ToolServerGetPayload<object>;

export function connectionRecords(tx: Transaction, scope: Scope & { workspaceId: string }) {
  const { workspaceId } = scope;
  const key = (id: string) => ({ workspaceId_id: { workspaceId, id } });
  const servers = () =>
    tx.toolServer.findMany({
      where: { workspaceId },
      orderBy: { name: "asc" },
      include: { connections: true },
    });
  return {
    servers,
    /** After checking access, show the accounts the public agent would see, including its default. */
    forPublicAgent: async (agentId: string) => {
      await enterScope(tx, { workspaceId, agentId, privateTo: null });
      try {
        return await servers();
      } finally {
        await enterScope(tx, scope);
      }
    },
    server: (id: string) =>
      tx.toolServer.findUnique({ where: key(id), include: { connections: true } }),
    addServer: (data: Server) => tx.toolServer.create({ data }),
    removeServer: (id: string, revision: string) =>
      tx.toolServer.deleteMany({ where: { workspaceId, id, revision } }),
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
          refreshing: null,
          startedAt: null,
        },
      }),
    remove: (id: string) => tx.connection.deleteMany({ where: { workspaceId, id } }),
    update: ({ id, revision, refreshing }: Grant, data: Prisma.ConnectionUpdateManyMutationInput) =>
      tx.connection.updateMany({ where: { workspaceId, id, revision, refreshing }, data }),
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
