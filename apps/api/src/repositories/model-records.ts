import type { Prisma, Transaction } from "@company/db";

const connectionFields = {
  id: true,
  name: true,
  address: true,
  sealedKey: true,
  models: { select: { name: true, contextWindow: true }, orderBy: { name: "asc" } },
} satisfies Prisma.ModelConnectionSelect;

/** Row-level security shows these rows to the workspace owner only. */
export function modelRecords(tx: Transaction, workspaceId: string) {
  return {
    connections: () =>
      tx.modelConnection.findMany({
        where: { workspaceId },
        select: connectionFields,
        orderBy: { createdAt: "asc" },
      }),

    connection: (id: string) =>
      tx.modelConnection.findUnique({
        where: { workspaceId_id: { workspaceId, id } },
        select: connectionFields,
      }),

    /** Keeps the rows of models that stay, so the one that Ask uses remains picked. */
    save: async (
      id: string,
      {
        models,
        ...connection
      }: {
        name: string;
        address: string;
        sealedKey: string | null;
        models: Array<{ name: string; contextWindow: number | null }>;
      },
    ) => {
      await tx.modelConnection.upsert({
        where: { workspaceId_id: { workspaceId, id } },
        create: { workspaceId, id, ...connection },
        update: connection,
        select: { id: true },
      });
      await tx.model.deleteMany({
        where: { workspaceId, connectionId: id, name: { notIn: models.map(({ name }) => name) } },
      });
      for (const { name, contextWindow } of models) {
        await tx.model.upsert({
          where: { workspaceId_connectionId_name: { workspaceId, connectionId: id, name } },
          create: { workspaceId, connectionId: id, name, contextWindow },
          update: { contextWindow },
          select: { name: true },
        });
      }
    },

    remove: (id: string) => tx.modelConnection.deleteMany({ where: { workspaceId, id } }),

    picked: () =>
      tx.askModel.findUnique({
        where: { workspaceId },
        select: { connectionId: true, model: true },
      }),

    pick: (picked: { connectionId: string; model: string }) =>
      tx.askModel.upsert({
        where: { workspaceId },
        create: { workspaceId, ...picked },
        update: picked,
        select: { model: true },
      }),
  };
}
