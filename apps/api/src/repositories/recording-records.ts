import type { Transaction } from "@company/db";
import { readLines } from "../domain/recording.ts";
import type { Lines } from "../domain/recording.ts";

/** Row-level security shows only what the acting person recorded in the last day. */
export function recordingRecords(tx: Transaction, workspaceId: string) {
  return {
    /** Does nothing when it is there already. */
    add: (recording: {
      id: string;
      conversationId: string;
      userId: string;
      actions: Lines;
      page: string | null;
    }) => tx.recording.createMany({ data: { workspaceId, ...recording }, skipDuplicates: true }),

    find: async (id: string) => {
      const row = await tx.recording.findUnique({ where: { workspaceId_id: { workspaceId, id } } });
      return row && { ...row, actions: readLines(row.actions) };
    },

    /** The newest first. */
    of: (conversationId: string) =>
      tx.recording.findMany({
        where: { workspaceId, conversationId },
        select: { id: true, conversationId: true, createdAt: true },
        orderBy: { createdAt: "desc" },
      }),

    remove: (id: string) => tx.recording.deleteMany({ where: { workspaceId, id } }),
  };
}
