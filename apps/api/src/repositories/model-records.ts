import type { Prisma, Transaction } from "@company/db";

const connectionFields = {
  id: true,
  name: true,
  address: true,
  sealedKey: true,
  models: {
    select: { name: true, contextWindow: true, reportsCost: true },
    orderBy: { name: "asc" },
  },
} satisfies Prisma.ModelConnectionSelect;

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

    /** Keeps the rows of models that stay. Deleting one that Ask uses would also delete the pick. */
    save: async (
      id: string,
      {
        models,
        ...connection
      }: {
        name: string;
        address: string;
        sealedKey: string | null;
        models: Array<{ name: string; contextWindow: number | null; reportsCost: boolean }>;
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
      for (const { name, ...known } of models) {
        await tx.model.upsert({
          where: { workspaceId_connectionId_name: { workspaceId, connectionId: id, name } },
          create: { workspaceId, connectionId: id, name, ...known },
          update: known,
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

    budget: () =>
      tx.budget.findUnique({ where: { workspaceId }, select: { unit: true, amount: true } }),

    setBudget: async (budget: { unit: "usd" | "tokens"; amount: number } | null) => {
      if (budget === null) {
        await tx.budget.deleteMany({ where: { workspaceId } });
        return;
      }
      await tx.budget.upsert({
        where: { workspaceId },
        create: { workspaceId, ...budget },
        update: budget,
        select: { unit: true },
      });
    },

    /** What endpoints reported since the month began, in UTC. */
    used: async () => {
      const [used] = await tx.$queryRaw<Array<{ usd: number; tokens: number }>>`
        SELECT "cost" AS "usd", "tokens" FROM "model_usage"
        WHERE "workspace_id" = ${workspaceId}::uuid
          AND "month" = date_trunc('month', now() AT TIME ZONE 'UTC')::date`;
      return used ?? { usd: 0, tokens: 0 };
    },

    /** Call this last in a transaction, because everyone else’s runs wait for the row. */
    addUsage: async (cost: number, tokens: number) => {
      await tx.$executeRaw`
        INSERT INTO "model_usage" ("workspace_id", "month", "cost", "tokens")
        VALUES (${workspaceId}::uuid, date_trunc('month', now() AT TIME ZONE 'UTC')::date, ${cost}, ${tokens})
        ON CONFLICT ("workspace_id", "month") DO UPDATE
        SET "cost" = "model_usage"."cost" + EXCLUDED."cost",
            "tokens" = "model_usage"."tokens" + EXCLUDED."tokens"`;
    },
  };
}
