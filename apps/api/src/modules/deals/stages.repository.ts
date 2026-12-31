import type { Transaction } from "@company/db";
import type { Signer } from "../../database/actors.ts";
import { purgeExpired } from "../customers/sales-rows.repository.ts";

interface Stage {
  id: string;
  name: string;
}

/** The steps of the deals of one workspace. Whoever writes needs the workspace alone. */
export function stageRecords(tx: Transaction, workspaceId: string) {
  return {
    /** From left to right. */
    all: () => tx.$queryRaw<Array<Stage>>`
      SELECT "id", "name" FROM "deal_stage"
      WHERE "workspace_id" = ${workspaceId}::uuid ORDER BY "position", "id"`,

    /** After the others. */
    add: async ({ id, name }: Stage) => {
      await tx.$executeRaw`
        INSERT INTO "deal_stage" ("workspace_id", "id", "name", "position")
        SELECT ${workspaceId}::uuid, ${id}::uuid, ${name}, coalesce(max("position") + 1, 0)
        FROM "deal_stage" WHERE "workspace_id" = ${workspaceId}::uuid`;
    },

    rename: async (id: string, name: string) => {
      await tx.dealStage.updateMany({ where: { workspaceId, id }, data: { name } });
    },

    order: async (ids: Array<string>) => {
      await tx.$executeRaw`
        UPDATE "deal_stage" s SET "position" = o."position"
        FROM unnest(${ids}::uuid[]) WITH ORDINALITY AS o ("id", "position")
        WHERE s."workspace_id" = ${workspaceId}::uuid AND s."id" = o."id"`;
    },

    /** How many deals it has that are not in Trash. */
    dealCount: (stageId: string) =>
      tx.deal.count({ where: { workspaceId, stageId, trashedAt: null } }),

    /** All its deals go to another stage first. Those that are not in Trash say so. */
    remove: async ({ id: actorId, runId }: Signer, stage: Stage, next: Stage) => {
      await purgeExpired(tx, workspaceId);
      const detail = JSON.stringify({ from: stage.name, to: next.name });
      await tx.$executeRaw`
        WITH moved AS (
          UPDATE "deal" SET "stage_id" = ${next.id}::uuid
          WHERE "workspace_id" = ${workspaceId}::uuid AND "stage_id" = ${stage.id}::uuid
          RETURNING "id", "trashed_at"
        )
        INSERT INTO "work_event" ("workspace_id", "deal_id", "actor_id", "run_id", "kind", "detail")
        SELECT ${workspaceId}::uuid, "id", ${actorId}::uuid, ${runId}::uuid, 'stage', ${detail}::jsonb
        FROM moved WHERE "trashed_at" IS NULL`;
      await tx.dealStage.deleteMany({ where: { workspaceId, id: stage.id } });
    },
  };
}
