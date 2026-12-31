import { randomUUID } from "node:crypto";
import { Prisma } from "@company/db";
import type { Database, Transaction } from "@company/db";
import type { DraftJob, Queue } from "../../platform/queue.ts";
import { readStoredDraft } from "./drafts.text.ts";
import type { Failure } from "./drafts.text.ts";
import { readLines } from "./recordings.rules.ts";
import type { Lines } from "./recordings.rules.ts";

interface Recording {
  id: string;
  userId: string;
  conversationId: string;
}

/** Row-level security shows only what the acting person recorded in the last day. */
export function recordingRecords(tx: Transaction, workspaceId: string, queue: Queue) {
  /** Has another draft written when `where` holds. Repeating it adds no job. */
  const beginDraft = async (
    { id, userId }: Recording,
    where: Prisma.RecordingWhereInput,
    data: Prisma.RecordingUpdateManyMutationInput,
  ) => {
    const attempt = randomUUID();
    const { count } = await tx.recording.updateMany({
      where: { workspaceId, id, drafting: null, ...where },
      data: { ...data, drafting: attempt, problem: Prisma.DbNull },
    });
    if (count === 1) {
      // What a computer said in an attempt that was lost does not count for this one.
      await tx.turn.deleteMany({ where: { workspaceId, recordingId: id } });
      await queue.addDraft(tx, { workspaceId, userId, recordingId: id, attempt });
    }
  };
  const ofAttempt = (id: string, attempt: string) => ({ workspaceId, id, drafting: attempt });

  return {
    /** Has a draft written too. Does nothing when it is there already. */
    add: async (recording: {
      id: string;
      conversationId: string;
      userId: string;
      actions: Lines;
      page: string | null;
    }) => {
      const attempt = randomUUID();
      const { count } = await tx.recording.createMany({
        data: { workspaceId, ...recording, drafting: attempt },
        skipDuplicates: true,
      });
      if (count === 1) {
        const { id, userId } = recording;
        await queue.addDraft(tx, { workspaceId, userId, recordingId: id, attempt });
      }
    },

    find: async (id: string) => {
      const row = await tx.recording.findUnique({ where: { workspaceId_id: { workspaceId, id } } });
      return (
        row && {
          ...row,
          actions: readLines(row.actions),
          draft: row.draft === null ? null : readStoredDraft(row.draft),
        }
      );
    },

    /** Whether this attempt still counts, which a worker asks twice a second. */
    isDrafting: async (id: string, attempt: string) =>
      (await tx.recording.count({ where: ofAttempt(id, attempt) })) === 1,

    /** The newest first. */
    of: (conversationId: string) =>
      tx.recording.findMany({
        where: { workspaceId, conversationId },
        select: { id: true, conversationId: true, createdAt: true },
        orderBy: { createdAt: "desc" },
      }),

    /** Only the first answer counts. An empty one leaves the draft as it is. */
    answer: async (recording: Recording, answer: string) => {
      const isOpen = { question: { not: null }, answer: null };
      if (answer) {
        await beginDraft(recording, isOpen, { answer });
      } else {
        await tx.recording.updateMany({
          where: { workspaceId, id: recording.id, drafting: null, ...isOpen },
          data: { answer },
        });
      }
    },

    tryAgain: (recording: Recording) =>
      beginDraft(recording, { problem: { not: Prisma.DbNull } }, {}),

    /** Changes nothing when this attempt is over. */
    saveDraft: (
      id: string,
      attempt: string,
      written: { draft: ReturnType<typeof readStoredDraft>; question: string | null },
    ) =>
      tx.recording.updateMany({
        where: ofAttempt(id, attempt),
        data: { ...written, drafting: null },
      }),

    saveProblem: (id: string, attempt: string, problem: Failure) =>
      tx.recording.updateMany({
        where: ofAttempt(id, attempt),
        data: { problem, drafting: null },
      }),

    remove: async (id: string) => {
      const { count } = await tx.recording.deleteMany({ where: { workspaceId, id } });
      return count === 1;
    },
  };
}

/** What a worker does about a recording that its person may not open any more. */
export function draftAttempts(db: Database) {
  return {
    /** Lets its person try again, unless this attempt has saved something. Also when they lost access. */
    endDraftAttempt: async ({ workspaceId, recordingId, attempt }: DraftJob) => {
      await db.$executeRaw`
        SELECT end_draft_attempt(${workspaceId}::uuid, ${recordingId}::uuid, ${attempt}::uuid)`;
    },
  };
}
