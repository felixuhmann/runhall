import { createHash } from "node:crypto";
import type { Prisma, Transaction } from "@company/db";
import type { ThreadFile } from "@company/shared";

/** Row-level security leaves out the files of threads that whoever acts cannot see. */
export function fileRecords(tx: Transaction, workspaceId: string) {
  const shown = { id: true, name: true, size: true } satisfies Prisma.FileSelect;
  const ownKey = (id: string) => ({ workspaceId_id: { workspaceId, id } });

  return {
    /**
     * It waits for a message that names it. Returns false when the ID belongs to another file, and
     * true when it is this one already.
     */
    add: async (file: {
      id: string;
      name: string;
      content: Uint8Array<ArrayBuffer>;
      by: string;
      copiedTo?: Date;
    }) => {
      const { count } = await tx.file.createMany({
        data: { workspaceId, size: file.content.length, ...file },
        skipDuplicates: true,
      });
      if (count === 1) {
        return true;
      }
      const hash = createHash("sha256").update(file.content).digest();
      const same = await tx.$queryRaw<Array<unknown>>`
        SELECT 1 FROM "file"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "id" = ${file.id}::uuid
          AND "by" = ${file.by}::uuid AND "name" = ${file.name} AND sha256("content") = ${hash}`;
      return same.length === 1;
    },

    find: (id: string) => tx.file.findUnique({ where: ownKey(id), select: shown }),

    ofThread: (conversationId: string) =>
      tx.file.findMany({
        where: { workspaceId, conversationId },
        select: shown,
        orderBy: { createdAt: "asc" },
      }),

    content: async (id: string) =>
      (await tx.file.findUnique({ where: ownKey(id), select: { content: true } }))?.content,

    /**
     * Those that this person or agent added and that no message names, or only one of this thread.
     * They stay like that until the transaction ends. Everyone locks them in the same order.
     */
    hold: (ids: Array<string>, by: string, conversationId: string) =>
      tx.$queryRaw<Array<ThreadFile & { conversationId: string | null }>>`
        SELECT "id", "name", "size", "conversation_id" AS "conversationId" FROM "file"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "id" = ANY(${ids}::uuid[])
          AND "by" = ${by}::uuid
          AND ("conversation_id" IS NULL OR "conversation_id" = ${conversationId}::uuid)
        ORDER BY "id" FOR UPDATE`,

    /** The names a thread has. Nobody else adds a file to it before the transaction ends. */
    names: async (conversationId: string) => {
      await tx.$queryRaw`
        SELECT 1 FROM "conversation"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "id" = ${conversationId}::uuid
        FOR NO KEY UPDATE`;
      const files = await tx.file.findMany({
        where: { workspaceId, conversationId },
        select: { name: true },
      });
      return new Set(files.map(({ name }) => name));
    },

    /** Needs `hold`, and a message that names them. Leaves out those that already have a thread. */
    send: async (conversationId: string, files: Array<ThreadFile>) => {
      for (const { id, name } of files) {
        await tx.file.updateMany({
          where: { workspaceId, id, conversationId: null },
          data: { conversationId, name },
        });
      }
    },

    /** Adds the same bytes to another thread, for whoever acts. False when they cannot see the file. */
    copy: async (from: string, { id, name }: Omit<ThreadFile, "size">, conversationId: string) =>
      (await tx.$executeRaw`
        INSERT INTO "file" ("workspace_id", "id", "conversation_id", "name", "size", "content", "by")
        SELECT "workspace_id", ${id}::uuid, ${conversationId}::uuid, ${name}, "size", "content", scope_actor()
        FROM "file" WHERE "workspace_id" = ${workspaceId}::uuid AND "id" = ${from}::uuid`) === 1,

    /**
     * Those in a thread that the computer with this home folder has no copy of, oldest first. Pictures
     * stay in the thread even when a reset gives the computer a new home folder.
     */
    uncopied: (conversationId: string, home: Date) =>
      tx.$queryRaw<Array<{ id: string; name: string }>>`
        SELECT f.id, f.name FROM "file" f
        WHERE f.workspace_id = ${workspaceId}::uuid AND f.conversation_id = ${conversationId}::uuid
          AND f.copied_to IS DISTINCT FROM ${home}
          AND NOT EXISTS (
            SELECT 1 FROM "event" e
            WHERE e.workspace_id = f.workspace_id AND e.conversation_id = f.conversation_id
              AND e.kind IN ('result', 'made') AND e.content->'output'->'picture'->>'id' = f.id::text
          )
        ORDER BY f.created_at`,

    setCopied: (id: string, home: Date) =>
      tx.file.updateMany({ where: { workspaceId, id }, data: { copiedTo: home } }),
  };
}
