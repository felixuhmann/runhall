import type { Prisma, Transaction } from "@company/db";
import { actorFields } from "../../database/actors.ts";

/** An agent and the person that its note is about. */
export interface NoteKey {
  agentId: string;
  userId: string;
}

const noteFields = {
  revision: true,
  text: true,
  createdAt: true,
  author: { select: actorFields },
} satisfies Prisma.PersonNoteSelect;

/**
 * What agents know about people, inside one transaction. Row-level security leaves out every note
 * but those about the acting person and those of the acting public agent.
 */
export function noteRecords(tx: Transaction, workspaceId: string) {
  /**
   * Holds until the transaction ends, so that changes of one note take turns. Not a row, because
   * the first change finds none.
   */
  const lock = async ({ agentId, userId }: NoteKey) => {
    const name = [workspaceId, agentId, userId].join("/");
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${name}, 0))`;
  };

  return {
    lock,

    /** Whether this version is still there. It stays so until the transaction ends. */
    holds: async (key: NoteKey, revision: number) => {
      await lock(key);
      return (await tx.personNote.count({ where: { workspaceId, ...key, revision } })) > 0;
    },

    /** Its text is empty after someone cleared it. Null before the first one. */
    newest: (key: NoteKey) =>
      tx.personNote.findFirst({
        where: { workspaceId, ...key },
        select: noteFields,
        orderBy: { revision: "desc" },
      }),

    /** Needs `lock`. Returns the new revision. An empty text deletes every version before it. */
    save: async (authorId: string, key: NoteKey, text: string) => {
      if (text === "") {
        await tx.personNote.deleteMany({ where: { workspaceId, ...key } });
      }
      const { revision } = await tx.personNote.create({
        data: { workspaceId, ...key, text, authorId, createdAt: new Date() },
        select: { revision: true },
      });
      return revision;
    },
  };
}
