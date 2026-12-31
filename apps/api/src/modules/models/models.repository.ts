import { Prisma } from "@company/db";
import type { Transaction } from "@company/db";
import { z } from "zod";
import type { Step } from "../runs/runs.schemas.ts";
import type { PickedModel, TestedModel } from "./picked-model.rules.ts";

const connectionFields = {
  id: true,
  name: true,
  address: true,
  sealedKey: true,
  budgetUnit: true,
  budgetAmount: true,
  models: {
    select: { name: true, contextWindow: true, reportsCost: true, readsPictures: true },
    orderBy: { name: "asc" },
  },
} satisfies Prisma.ModelConnectionSelect;

/** Who a request was for. */
interface Spender {
  /** Whose words began the work, also with a public agent. */
  personId: string;
  /** Null for help with writing. */
  agentId: string | null;
  /** What the provider is called now. */
  provider: string;
}
interface Budget {
  unit: "usd" | "tokens";
  amount: number;
}
type Spent = PickedModel & Pick<Step, "cost" | "tokens">;

/** How Prisma reports a write that points at a row that is not there. */
const foreignKeyMissing = z.object({ code: z.literal("P2003") });

/** Null when the model or the device was removed after the caller found it. PostgreSQL then ends the transaction. */
export async function unlessModelRemoved<T>(write: Promise<T>): Promise<T | null> {
  try {
    return await write;
  } catch (error) {
    if (foreignKeyMissing.safeParse(error).success) {
      return null;
    }
    throw error;
  }
}

const today = () => Prisma.sql`(${new Date()}::timestamptz AT TIME ZONE 'UTC')::date`;

export function modelRecords(tx: Transaction, workspaceId: string) {
  /**
   * Sums what was reported since the first of the month or since Monday. Rounded, because a sum of
   * floats can end just below the amount of a budget that it has reached.
   */
  const usedSince = async (period: "month" | "week", whose: Prisma.Sql) => {
    const [used] = await tx.$queryRaw<[{ usd: number; tokens: number }]>`
      SELECT round(coalesce(sum("cost"), 0)::numeric, 9)::float8 AS "usd", coalesce(sum("tokens_in" + "tokens_out"), 0) AS "tokens"
      FROM "model_usage"
      WHERE "workspace_id" = ${workspaceId}::uuid AND ${whose}
        AND "day" >= date_trunc(${period}, ${today()})::date`;
    return used;
  };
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

    save: (id: string, connection: { name: string; address: string; sealedKey: string | null }) =>
      tx.modelConnection.upsert({
        where: { workspaceId_id: { workspaceId, id } },
        create: { workspaceId, id, ...connection },
        update: connection,
        select: { id: true },
      }),

    saveModel: (connectionId: string, { name, ...known }: TestedModel) =>
      tx.model.upsert({
        where: { workspaceId_connectionId_name: { workspaceId, connectionId, name } },
        create: { workspaceId, connectionId, name, ...known },
        update: known,
        select: { name: true },
      }),

    /** Also deletes the pick, if this is the default model. */
    removeModel: (connectionId: string, name: string) =>
      tx.model.deleteMany({ where: { workspaceId, connectionId, name } }),

    remove: (id: string) => tx.modelConnection.deleteMany({ where: { workspaceId, id } }),

    picked: () =>
      tx.defaultModel.findUnique({
        where: { workspaceId },
        select: { connectionId: true, model: true },
      }),

    pick: (picked: { connectionId: string; model: string }) =>
      tx.defaultModel.upsert({
        where: { workspaceId },
        create: { workspaceId, ...picked },
        update: picked,
        select: { model: true },
      }),

    setBudget: (id: string, budget: Budget | null) =>
      tx.modelConnection.updateMany({
        where: { workspaceId, id },
        data: { budgetUnit: budget?.unit ?? null, budgetAmount: budget?.amount ?? null },
      }),

    /** What a provider reported since the month began, in UTC. Needs the view of the owner. */
    used: (connectionId: string) =>
      usedSince("month", Prisma.sql`"connection_id" = ${connectionId}::uuid`),

    /** Null without a limit, and for someone who left. Only that person and admins can read it. */
    budgetOf: (personId: string) =>
      tx.personBudget.findUnique({
        where: { workspaceId_personId: { workspaceId, personId } },
        select: {
          unit: true,
          amount: true,
          member: { select: { user: { select: { name: true } } } },
        },
      }),

    setBudgetOf: async (personId: string, budget: Budget | null) => {
      const key = { workspaceId, personId };
      await (budget
        ? tx.personBudget.upsert({
            where: { workspaceId_personId: key },
            create: { ...key, ...budget },
            update: budget,
          })
        : tx.personBudget.deleteMany({ where: key }));
    },

    /** What counted for a person since Monday, in UTC. Others need the view of an admin. */
    usedBy: (personId: string) => usedSince("week", Prisma.sql`"person_id" = ${personId}::uuid`),

    /**
     * Adds a request to what its person used today. Call this last in a transaction, because
     * another thread of the same person and agent waits for the row.
     */
    addUsage: async (
      { personId, agentId, provider }: Spender,
      { connectionId, model, cost, tokens }: Spent,
    ) => {
      const [tokensIn, tokensOut] = [tokens.input ?? 0, tokens.output ?? 0];
      await tx.$executeRaw`
        INSERT INTO "model_usage" ("workspace_id", "day", "person_id", "agent_id", "connection_id",
          "connection_name", "model", "cost", "tokens_in", "tokens_out", "tokens_without_price")
        VALUES (${workspaceId}::uuid, ${today()}, ${personId}::uuid, ${agentId}::uuid,
          ${connectionId}::uuid, ${provider}, ${model}, ${cost ?? 0}, ${tokensIn}, ${tokensOut},
          ${cost === null ? tokensIn + tokensOut : 0})
        ON CONFLICT ("workspace_id", "day", "person_id", "agent_id", "connection_id", "model") DO UPDATE
        SET "connection_name" = EXCLUDED."connection_name",
            "cost" = "model_usage"."cost" + EXCLUDED."cost",
            "tokens_in" = "model_usage"."tokens_in" + EXCLUDED."tokens_in",
            "tokens_out" = "model_usage"."tokens_out" + EXCLUDED."tokens_out",
            "tokens_without_price" = "model_usage"."tokens_without_price" + EXCLUDED."tokens_without_price"`;
    },
  };
}
