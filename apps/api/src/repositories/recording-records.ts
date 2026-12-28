import { randomUUID } from "node:crypto";
import { Prisma } from "@company/db";
import type { Transaction } from "@company/db";
import { readStoredDraft } from "../domain/draft.ts";
import type { Failure } from "../domain/draft.ts";
import { readLines } from "../domain/recording.ts";
import type { Lines } from "../domain/recording.ts";
import type { Queue } from "./queue.ts";

interface Recording {
  id: string;
  userId: string;
  conversationId: string;
}

/** Row-level security shows only what the acting person recorded in the last day. */
export function recordingRecords(tx: Transaction, workspaceId: string, queue: Queue) {
  /**
   * What says that a draft is being written. A thread on a device gets none, and no job either, because
   * that could still wait when its person goes on with a model of the workspace.
   */
  const attemptIn = async (conversationId: string) => {
    const isOnDevice = await tx.conversation.count({
      where: { workspaceId, id: conversationId, deviceId: { not: null } },
    });
    return isOnDevice
      ? { drafting: null, problem: "on_device" satisfies Failure }
      : { drafting: randomUUID(), problem: Prisma.DbNull };
  };
  /** Has another draft written when `where` holds. Repeating it adds no job. */
  const beginDraft = async (
    { id, userId, conversationId }: Recording,
    where: Prisma.RecordingWhereInput,
    data: Prisma.RecordingUpdateManyMutationInput,
  ) => {
    const attempt = await attemptIn(conversationId);
    const { count } = await tx.recording.updateMany({
      where: { workspaceId, id, drafting: null, ...where },
      data: { ...data, ...attempt },
    });
    if (count === 1 && attempt.drafting) {
      await queue.addDraft(tx, { workspaceId, userId, recordingId: id, attempt: attempt.drafting });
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
      const attempt = await attemptIn(recording.conversationId);
      const { count } = await tx.recording.createMany({
        data: { workspaceId, ...recording, ...attempt },
        skipDuplicates: true,
      });
      if (count === 1 && attempt.drafting) {
        const { id, userId } = recording;
        await queue.addDraft(tx, {
          workspaceId,
          userId,
          recordingId: id,
          attempt: attempt.drafting,
        });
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
