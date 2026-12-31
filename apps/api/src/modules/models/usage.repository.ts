import { Prisma } from "@company/db";
import type { Transaction } from "@company/db";
import { actorFields, authorOf } from "../../database/actors.ts";

interface Sums {
  cost: number;
  tokensIn: number;
  tokensOut: number;
  tokensWithoutPrice: number;
}

const sums = Prisma.sql`sum("cost") AS "cost", sum("tokens_in") AS "tokensIn",
  sum("tokens_out") AS "tokensOut", sum("tokens_without_price") AS "tokensWithoutPrice"`;

const first = (month: string) => Prisma.sql`${month + "-01"}::date`;
/** Null for everyone. Someone who sees only their own rows gets no others either way. */
const of = (personIds: Array<string> | null) =>
  personIds ? Prisma.sql`AND "person_id" = ANY(${personIds}::uuid[])` : Prisma.empty;

/** What was used in whole months. A month is written like 2026-12, and all of them are in UTC. */
export function usageRecords(tx: Transaction, workspaceId: string) {
  return {
    /** For each person and month since this one. Adds up days first, because naming months is slow. */
    byMonth: (since: string, personIds: Array<string> | null) =>
      tx.$queryRaw<Array<Sums & { month: string; personId: string }>>`
        SELECT to_char("day", 'YYYY-MM') AS "month", "personId", sum("cost") AS "cost",
          sum("tokensIn") AS "tokensIn", sum("tokensOut") AS "tokensOut",
          sum("tokensWithoutPrice") AS "tokensWithoutPrice"
        FROM (
          SELECT "day", "person_id" AS "personId", ${sums} FROM "model_usage"
          WHERE "workspace_id" = ${workspaceId}::uuid AND "day" >= ${first(since)} ${of(personIds)}
          GROUP BY "day", "person_id"
        ) days GROUP BY 1, 2`,

    /** For each agent and model in a month. A provider goes by one name, the last it had there. */
    byModel: (month: string, personIds: Array<string> | null) =>
      tx.$queryRaw<
        Array<
          Sums & { agentId: string | null; connectionId: string; provider: string; model: string }
        >
      >`
        WITH shown AS (
          SELECT * FROM "model_usage"
          WHERE "workspace_id" = ${workspaceId}::uuid AND "day" >= ${first(month)}
            AND "day" < ${first(month)} + interval '1 month' ${of(personIds)}
        ), names AS (
          SELECT DISTINCT ON ("connection_id") "connection_id", "connection_name" AS "provider"
          FROM shown ORDER BY "connection_id", "day" DESC, "connection_name"
        )
        SELECT "agent_id" AS "agentId", "connection_id" AS "connectionId", "model", "provider", ${sums}
        FROM shown JOIN names USING ("connection_id")
        GROUP BY "agent_id", "connection_id", "model", "provider"`,

    /** People and agents, also those who left or were deleted. */
    actors: async (ids: Array<string>) => {
      const found = await tx.actor.findMany({
        where: { workspaceId, id: { in: ids } },
        select: { id: true, ...actorFields },
      });
      return new Map(found.map(({ id, ...actor }) => [id, authorOf(actor)]));
    },
  };
}
