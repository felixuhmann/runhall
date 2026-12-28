import { Prisma } from "@company/db";
import type { Transaction } from "@company/db";
import type { ViewValues } from "../domain/issue.ts";

interface ViewRow extends ViewValues {
  id: string;
  /** Counts how often the settings were saved. */
  revision: number;
}

const columns = Prisma.sql`"id"::text, "name", "settings", "revision"`;

/** The saved views of one workspace, inside one transaction. Everyone in it sees and changes all. */
export function viewRecords(tx: Transaction, workspaceId: string) {
  return {
    all: () => tx.$queryRaw<Array<ViewRow>>`
      SELECT ${columns} FROM "saved_view"
      WHERE "workspace_id" = ${workspaceId}::uuid ORDER BY lower("name"), "id"`,

    find: async (id: string) => {
      const [view] = await tx.$queryRaw<Array<ViewRow>>`
        SELECT ${columns} FROM "saved_view"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "id" = ${id}::uuid`;
      return view;
    },

    /** With the same ID there is one already, and it stays as it is. */
    create: async ({ id, name, settings }: Omit<ViewRow, "revision">) => {
      // DO NOTHING would not give the one that is there.
      const [view] = await tx.$queryRaw<[ViewRow]>`
        INSERT INTO "saved_view" ("workspace_id", "id", "name", "settings")
        VALUES (${workspaceId}::uuid, ${id}::uuid, ${name}, ${JSON.stringify(settings)}::jsonb)
        ON CONFLICT ("workspace_id", "id") DO UPDATE SET "name" = "saved_view"."name"
        RETURNING ${columns}`;
      return view;
    },

    /** Undefined when it is gone. */
    rename: async (id: string, name: string) => {
      const [view] = await tx.$queryRaw<Array<ViewRow>>`
        UPDATE "saved_view" SET "name" = ${name}
        WHERE "workspace_id" = ${workspaceId}::uuid AND "id" = ${id}::uuid
        RETURNING ${columns}`;
      return view;
    },

    /** Undefined when it is gone or someone saved other settings since `revision`. */
    update: async (id: string, { settings, revision }: Pick<ViewRow, "settings" | "revision">) => {
      const [view] = await tx.$queryRaw<Array<ViewRow>>`
        UPDATE "saved_view"
        SET "settings" = ${JSON.stringify(settings)}::jsonb, "revision" = "revision" + 1
        WHERE "workspace_id" = ${workspaceId}::uuid AND "id" = ${id}::uuid
          AND "revision" = ${revision}
        RETURNING ${columns}`;
      return view;
    },

    remove: async (id: string) => {
      await tx.savedView.deleteMany({ where: { workspaceId, id } });
    },
  };
}
