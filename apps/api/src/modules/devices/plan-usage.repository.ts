import type { Transaction } from "@company/db";
import { storable } from "../../platform/stored-json.ts";
import { totalOf } from "../models/plan-usage.rules.ts";
import type { UsedTokens, UsedModels } from "../models/prices.rules.ts";

/** What turns used of the plans of a person. Whoever acts has to be that person. */
export function planUsageRecords(tx: Transaction, workspaceId: string) {
  return {
    /**
     * What a turn on this device used so far. Whatever is not more than before changes nothing. A turn that
     * is gone needs the row that it already has.
     */
    save: async (
      { userId, deviceId }: { userId: string; deviceId: string },
      turnId: string,
      models: UsedModels,
    ) => {
      await tx.$executeRaw`
        INSERT INTO "plan_usage" ("workspace_id", "turn_id", "user_id", "harness", "at", "models", "total")
        SELECT ${workspaceId}::uuid, ${turnId}::uuid, ${userId}::uuid, its.harness, its.at,
          ${JSON.stringify(storable({ models }))}::jsonb->'models', ${totalOf(models)}::bigint
        FROM (
          SELECT t."begin"->>'harness' AS harness, t."created_at" AS at FROM "turn" t
          WHERE t."workspace_id" = ${workspaceId}::uuid AND t."id" = ${turnId}::uuid
            AND t."device_id" = ${deviceId}::uuid
          UNION ALL
          SELECT p."harness", p."at" FROM "plan_usage" p
          WHERE p."workspace_id" = ${workspaceId}::uuid AND p."turn_id" = ${turnId}::uuid
          LIMIT 1
        ) its
        ON CONFLICT ("workspace_id", "turn_id") DO UPDATE
          SET "models" = EXCLUDED."models", "total" = EXCLUDED."total"
          WHERE "plan_usage"."total" < EXCLUDED."total"`;
    },

    /** For each hour or day in UTC, coding tool and model. */
    since: (userId: string, since: Date, unit: "hour" | "day") =>
      tx.$queryRaw<Array<UsedTokens & { start: Date; harness: string; model: string }>>`
        SELECT date_trunc(${unit}, p."at", 'UTC') AS "start", p."harness", m."model",
          sum(m."input")::float8 AS "input", sum(m."cacheRead")::float8 AS "cacheRead",
          sum(m."cacheWrite")::float8 AS "cacheWrite",
          sum(m."cacheWriteHour")::float8 AS "cacheWriteHour", sum(m."output")::float8 AS "output"
        FROM "plan_usage" p CROSS JOIN LATERAL jsonb_to_recordset(p."models") AS m("model" text,
          "input" bigint, "cacheRead" bigint, "cacheWrite" bigint, "cacheWriteHour" bigint, "output" bigint)
        WHERE p."workspace_id" = ${workspaceId}::uuid AND p."user_id" = ${userId}::uuid
          AND p."at" >= ${since}
        GROUP BY 1, 2, 3 ORDER BY 1, 2, 3`,
  };
}
