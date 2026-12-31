import type { Transaction } from "@company/db";
import type { LookBack, Queue } from "../../platform/queue.ts";
import type { RunKey } from "../runs/events.repository.ts";

/** When an agent looks back at a run to learn from it, and which worker does. */
export function lookBackRecords(tx: Transaction, workspaceId: string, queue: Queue) {
  /**
   * Whether this run was longer work that nobody has looked back at, and the last word in its thread.
   * Not while a card waits, because the work goes on after it.
   * Not in a task, where the caller has the result, and not in an Only me thread of a public agent,
   * because everyone who can use the agent can read what it learns.
   */
  const isLookBackDue = async ({ conversationId, runId }: RunKey, steps: number) => {
    const [due] = await tx.$queryRaw<Array<{ due: boolean }>>`
      SELECT true AS "due" FROM "conversation" c
      JOIN "agent" a ON a."workspace_id" = c."workspace_id" AND a."id" = c."agent_id" AND a."learns"
      JOIN "run" r ON r."workspace_id" = c."workspace_id" AND r."conversation_id" = c."id" AND r."id" = ${runId}::uuid
      WHERE c."workspace_id" = ${workspaceId}::uuid AND c."id" = ${conversationId}::uuid
        AND r."status" = 'complete' AND (c."agent_kind" = 'private' OR c."private_to" IS NULL)
        AND NOT EXISTS (SELECT 1 FROM "run" later WHERE later."workspace_id" = c."workspace_id"
          AND later."conversation_id" = c."id" AND later."created_at" > r."created_at")
        AND NOT EXISTS (SELECT 1 FROM "task" t WHERE t."workspace_id" = c."workspace_id"
          AND (t."conversation_id" = c."id" OR (t."caller_conversation_id" = c."id" AND t."reported_at" IS NULL)))
        AND NOT EXISTS (SELECT 1 FROM "request" q WHERE q."workspace_id" = c."workspace_id"
          AND q."conversation_id" = c."id" AND q."state" = 'open')
        AND (SELECT count(*) FROM "event" e WHERE e."workspace_id" = c."workspace_id" AND e."conversation_id" = c."id"
          AND e."kind" = 'step' AND e."position" > c."looked_back_to") >= ${steps}::int`;
    return due !== undefined;
  };

  return {
    /** Saved with the answer. The agent waits a little, because the person may go on writing. */
    lookBackLater: async (
      { conversationId, runId }: RunKey,
      { lookBackSteps, quiet }: { lookBackSteps: number; quiet: number },
    ) => {
      if (await isLookBackDue({ conversationId, runId }, lookBackSteps)) {
        await tx.run.updateMany({ where: { workspaceId, id: runId }, data: { lookBack: 0 } });
        await queue.addLookBack(tx, { workspaceId, conversationId, runId }, quiet);
      }
    },

    /** Makes the caller the only one who looks back. False when another worker has it or it is over. */
    takeLookBack: async ({ runId, attempt }: LookBack) =>
      (
        await tx.run.updateMany({
          where: { workspaceId, id: runId, lookBack: { lt: attempt } },
          data: { lookBack: attempt },
        })
      ).count === 1,

    /** Whether the caller still has it and nothing was added to the thread since `upTo`. */
    isLookingBack: async (job: LookBack, upTo: number, steps: number) =>
      (await tx.run.count({
        where: { workspaceId, id: job.runId, lookBack: job.attempt },
      })) === 1 &&
      (await tx.event.count({
        where: { workspaceId, conversationId: job.conversationId, position: { gt: upTo } },
      })) === 0 &&
      (await isLookBackDue(job, steps)),

    endLookBack: async ({ runId, attempt }: LookBack) => {
      await tx.run.updateMany({
        where: { workspaceId, id: runId, lookBack: attempt },
        data: { lookBack: null },
      });
    },

    /**
     * Whether the agent may still add what it learns. Not longer than the queue keeps such a job,
     * because every worker that had it can be lost.
     */
    isLookBackPending: async (conversationId: string) => {
      const [found] = await tx.$queryRaw<Array<{ pending: boolean }>>`
        SELECT r."look_back" IS NOT NULL AND r."status" = 'complete' AND EXISTS (
          SELECT 1 FROM "event" e WHERE e."workspace_id" = r."workspace_id"
            AND e."conversation_id" = r."conversation_id" AND e."run_id" = r."id"
            AND e."kind" = 'step' AND e."created_at" > now() - interval '1 hour') AS "pending"
        FROM "run" r
        WHERE r."workspace_id" = ${workspaceId}::uuid AND r."conversation_id" = ${conversationId}::uuid
        ORDER BY r."created_at" DESC LIMIT 1`;
      return found?.pending ?? false;
    },

    /** Needs `hold`. The next look back counts only the steps after this. */
    markLookedBack: async (conversationId: string) => {
      const { _max: last } = await tx.event.aggregate({
        where: { workspaceId, conversationId },
        _max: { position: true },
      });
      await tx.conversation.updateMany({
        where: { workspaceId, id: conversationId },
        data: { lookedBackTo: last.position ?? 0 },
      });
    },
  };
}
