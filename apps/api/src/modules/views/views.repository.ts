import { Prisma } from "@company/db";
import type { Transaction } from "@company/db";
import type { CreateViewInput, SavedView, UpdateViewInput } from "@company/shared";

const columns = Prisma.sql`"kind", "id"::text, "name", "settings", "revision"`;

/** The saved views of one workspace, inside one transaction. Everyone in it sees and changes all. */
export function viewRecords(tx: Transaction, workspaceId: string) {
  return {
    all: <Kind extends SavedView["kind"]>(kind: Kind) => tx.$queryRaw<
      Array<Extract<SavedView, { kind: Kind }>>
    >`
      SELECT ${columns} FROM "saved_view"
      WHERE "workspace_id" = ${workspaceId}::uuid AND "kind" = ${kind}::"view_kind"
      ORDER BY lower("name"), "id"`,

    find: async (id: string) => {
      const [view] = await tx.$queryRaw<Array<SavedView>>`
        SELECT ${columns} FROM "saved_view"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "id" = ${id}::uuid`;
      return view;
    },

    /** With the same ID there is one already, and it stays as it is. */
    create: async ({ kind, id, name, settings }: CreateViewInput) => {
      // DO NOTHING would not give the one that is there.
      const [view] = await tx.$queryRaw<[SavedView]>`
        INSERT INTO "saved_view" ("workspace_id", "kind", "id", "name", "settings")
        VALUES (
          ${workspaceId}::uuid, ${kind}::"view_kind", ${id}::uuid, ${name},
          ${JSON.stringify(settings)}::jsonb
        )
        ON CONFLICT ("workspace_id", "id") DO UPDATE SET "name" = "saved_view"."name"
        RETURNING ${columns}`;
      return view;
    },

    /** Undefined when it is gone. */
    rename: async (id: string, name: string) => {
      const [view] = await tx.$queryRaw<Array<SavedView>>`
        UPDATE "saved_view" SET "name" = ${name}
        WHERE "workspace_id" = ${workspaceId}::uuid AND "id" = ${id}::uuid
        RETURNING ${columns}`;
      return view;
    },

    /** Undefined when it is gone, of another kind, or saved with other settings since `revision`. */
    update: async (id: string, { kind, settings, revision }: UpdateViewInput) => {
      const [view] = await tx.$queryRaw<Array<SavedView>>`
        UPDATE "saved_view"
        SET "settings" = ${JSON.stringify(settings)}::jsonb, "revision" = "revision" + 1
        WHERE "workspace_id" = ${workspaceId}::uuid AND "id" = ${id}::uuid
          AND "kind" = ${kind}::"view_kind" AND "revision" = ${revision}
        RETURNING ${columns}`;
      return view;
    },

    remove: async (id: string) => {
      await tx.savedView.deleteMany({ where: { workspaceId, id } });
    },
  };
}
