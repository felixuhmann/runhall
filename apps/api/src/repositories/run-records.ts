import { Prisma } from "@company/db";
import type { Transaction } from "@company/db";
import { z } from "zod";
import { readEvent } from "../domain/run.ts";
import type { Draft, Reason, RunEvent, Step } from "../domain/run.ts";
import type { Queue } from "./queue.ts";

interface RunKey {
  conversationId: string;
  runId: string;
}

/** The right to write a run, until another worker takes it. */
export interface Claim extends RunKey {
  claim: number;
}

const storableText = (text: string) => text.replaceAll("\0", "").toWellFormed();

/** PostgreSQL stores neither NUL nor halves of characters, and a model can send both. */
const storable = (content: object) =>
  z.record(z.string(), z.json()).parse(
    JSON.parse(
      JSON.stringify(content, (_, part: unknown) => {
        if (typeof part === "string") {
          return storableText(part);
        }
        return typeof part === "object" && part !== null && !Array.isArray(part)
          ? Object.fromEntries(
              Object.entries(part).map(([name, value]) => [storableText(name), value]),
            )
          : part;
      }),
    ),
  );

/** One person's conversations inside one transaction. Row-level security leaves out all others. */
export function runRecords(tx: Transaction, workspaceId: string, queue: Queue) {
  const held = ({ runId, claim }: Claim) =>
    ({ workspaceId, id: runId, claim, status: "running" }) satisfies Prisma.RunWhereInput;

  /** Needs the lock on the run that changing it gives, so that two events never get the same position. */
  const append = async ({ conversationId, runId }: RunKey, { kind, content }: RunEvent) => {
    const { _max: last } = await tx.event.aggregate({
      where: { workspaceId, conversationId },
      _max: { position: true },
    });
    await tx.event.createMany({
      data: {
        workspaceId,
        conversationId,
        runId,
        position: (last.position ?? 0) + 1,
        kind,
        content: storable(content),
      },
    });
  };

  return {
    ask: async (userId: string, { conversationId, runId }: RunKey, question: string) => {
      const { count } = await tx.conversation.createMany({
        data: { workspaceId, id: conversationId, userId },
        skipDuplicates: true,
      });
      if (count === 0) {
        return false;
      }
      await tx.run.createMany({ data: { workspaceId, id: runId, conversationId } });
      await append({ conversationId, runId }, { kind: "question", content: { text: question } });
      await queue.add(tx, conversationId, { workspaceId, userId, runId });
      return true;
    },

    latest: (conversationId: string) =>
      tx.run.findFirst({
        where: { workspaceId, conversationId },
        select: { id: true, status: true, reason: true, draft: true },
        orderBy: { createdAt: "desc" },
      }),

    events: async (conversationId: string, after = 0) => {
      const rows = await tx.event.findMany({
        where: { workspaceId, conversationId, position: { gt: after } },
        select: { position: true, runId: true, kind: true, content: true },
        orderBy: { position: "asc" },
      });
      return rows.map(({ position, runId, ...stored }) => ({
        position,
        runId,
        event: readEvent(stored),
      }));
    },

    /**
     * Makes the caller the only one who may write. Null when there is nothing left to do, or when a
     * later attempt already has the run, because a frozen worker can get its job late.
     */
    take: async (runId: string, attempt: number): Promise<Claim | null> => {
      const [run] = await tx.run.updateManyAndReturn({
        where: {
          workspaceId,
          id: runId,
          status: { in: ["queued", "running"] },
          claim: { lt: attempt },
        },
        data: { claim: attempt, status: "running", draft: Prisma.DbNull },
        select: { conversationId: true, claim: true },
      });
      return run ? { ...run, runId } : null;
    },

    holds: async (claim: Claim) => (await tx.run.count({ where: held(claim) })) === 1,

    /** Returns false when the run was stopped or taken by another worker, and changes nothing. */
    saveDraft: async (claim: Claim, draft: Draft) => {
      const { count } = await tx.run.updateMany({
        where: held(claim),
        data: { draft: storable(draft) },
      });
      return count === 1;
    },

    saveStep: async (claim: Claim, step: Step, isAnswer: boolean) => {
      const { count } = await tx.run.updateMany({
        where: held(claim),
        data: { draft: Prisma.DbNull, ...(isAnswer && { status: "complete" }) },
      });
      if (count === 1) {
        await append(claim, { kind: "step", content: step });
      }
      return count === 1;
    },

    /** Keeps the draft, which shows how far the step came. */
    pause: (claim: Claim, reason: Reason) =>
      tx.run.updateMany({ where: held(claim), data: { status: "paused", reason } }),

    stop: async (conversationId: string) => {
      const [run] = await tx.$queryRaw<Array<{ id: string; text: string | null }>>`
        SELECT "id", "draft"->>'text' AS "text" FROM "run"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "conversation_id" = ${conversationId}::uuid
          AND "status" IN ('queued', 'running')
        FOR UPDATE`;
      if (!run) {
        return;
      }
      await tx.run.updateMany({
        where: { workspaceId, id: run.id },
        data: { status: "stopped", draft: Prisma.DbNull },
      });
      if (run.text) {
        await append(
          { conversationId, runId: run.id },
          { kind: "stopped", content: { text: run.text } },
        );
      }
    },
  };
}
