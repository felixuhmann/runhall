import { Prisma } from "@company/db";
import type { Transaction } from "@company/db";
import { DEVICE_GONE_SECONDS, planPause, turnPart } from "@company/shared";
import type { PlanPause, TurnPart } from "@company/shared";
import { z } from "zod";
import { storable } from "../../platform/stored-json.ts";
import type { Claim } from "../runs/claims.repository.ts";
import type { RunKey } from "../runs/events.repository.ts";
import type { Begin, Result } from "./turns.schemas.ts";

/**
 * How long a turn waits for a computer that it does not hear from, and for its first part. The runner
 * gives up after the same.
 */
const PATIENCE = Prisma.sql`make_interval(secs => ${DEVICE_GONE_SECONDS}::int)`;

interface DownPart {
  number: number;
  result: Result;
}

/** What a turn is for: a claim of a run, a look back at one, or the draft from a recording. */
export type TurnOf = Claim | DraftKey;
interface DraftKey {
  conversationId: string;
  recordingId: string;
}
const ofWhat = (its: RunKey | DraftKey) =>
  "runId" in its ? { runId: its.runId } : { recordingId: its.recordingId };

const part = turnPart.nullable();
const draft = z.object({ number: z.int(), text: z.string() });

/**
 * What a worker and a device tell each other about their work. Whoever acts has to be the person of the
 * device, because nobody else sees any of it.
 */
export function turnRecords(tx: Transaction, workspaceId: string) {
  /** What the device has said in the turn that there is. */
  const left = async (its: RunKey | DraftKey) => {
    const rows = await tx.turnPart.findMany({
      where: { workspaceId, turn: ofWhat(its), direction: "up" },
      orderBy: { number: "asc" },
    });
    return rows.flatMap(({ content }): TurnPart | Array<TurnPart> => part.parse(content) ?? []);
  };

  const top = (conversationId: string) =>
    Prisma.sql`top_thread(${workspaceId}::uuid, ${conversationId}::uuid)`;

  /**
   * Why no turn may begin now: the plan or key failed in the turn that there is, or it began to cost
   * extra anywhere from the thread at the top down. It names the coding tool and the computer that said
   * so, because the thread can have moved to another since. Needs the lock on the run, so that no part
   * comes after it.
   */
  const refusal = async (its: RunKey | DraftKey): Promise<PlanPause | null> => {
    const which =
      "runId" in its
        ? Prisma.sql`t."run_id" = ${its.runId}::uuid`
        : Prisma.sql`t."recording_id" = ${its.recordingId}::uuid`;
    const [found] = await tx.$queryRaw<Array<{ pause: unknown }>>`
      SELECT coalesce((
        SELECT paid_refusal(c."id") FROM "conversation" c
        WHERE c."workspace_id" = ${workspaceId}::uuid AND c."id" = ${its.conversationId}::uuid
          AND c."device_id" IS NOT NULL
      ), (
        SELECT plan_pause(p."content", t."begin", d."name") FROM "turn" t
        JOIN "device" d ON d."workspace_id" = t."workspace_id" AND d."id" = t."device_id"
        JOIN "turn_part" p ON p."workspace_id" = t."workspace_id" AND p."turn_id" = t."id"
        WHERE t."workspace_id" = ${workspaceId}::uuid AND ${which} AND p."direction" = 'up'
          AND p."content"->>'kind' = 'refused' AND p."content"->>'reason' <> 'extra_usage'
        ORDER BY p."number" DESC LIMIT 1
      )) AS "pause"`;
    return planPause.nullable().parse(found?.pause ?? null);
  };

  return {
    left,
    refusal,

    /**
     * Comes before a lock on a run, so that nothing begins or pauses while another task says that the
     * plan costs extra, or while its person tries again.
     */
    holdTree: (conversationId: string) =>
      tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${top(conversationId)}::text, 0))`,

    /** The threads that paused because the plan began to cost extra, from the one at the top down. */
    paidPauses: async (conversationId: string) => {
      const rows = await tx.$queryRaw<Array<{ id: string }>>`
        WITH RECURSIVE tree AS (
          SELECT ${top(conversationId)} AS id
          UNION ALL
          SELECT t."conversation_id" FROM tree JOIN "task" t
            ON t."workspace_id" = ${workspaceId}::uuid AND t."caller_conversation_id" = tree.id
          WHERE t."conversation_id" IS NOT NULL
        )
        SELECT tree.id::text FROM tree JOIN "run" r
          ON r."workspace_id" = ${workspaceId}::uuid AND r."conversation_id" = tree.id
        WHERE r."status" = 'paused' AND r."reason"->>'because' = 'extra_usage' ORDER BY tree.id`;
      return rows.map(({ id }) => id);
    },

    mayCostExtra: (conversationId: string) =>
      tx.$executeRaw`SELECT may_cost_extra(${conversationId}::uuid)`,

    /**
     * Takes the place of the turn that there was. When the plan or key of the person has just failed
     * there, it says so and begins none. Needs `holdTree` and the lock on the run, so that no part of this
     * or another task comes in between.
     */
    begin: async (
      its: TurnOf,
      { id, deviceId, begin }: { id: string; deviceId: string; begin: Begin },
    ): Promise<PlanPause | null> => {
      const refused = await refusal(its);
      if (refused) {
        return refused;
      }
      const claim = "runId" in its ? its.claim : -1;
      await tx.turn.deleteMany({ where: { workspaceId, ...ofWhat(its) } });
      await tx.turn.createMany({
        data: { workspaceId, id, ...ofWhat(its), claim, deviceId, begin: storable(begin) },
      });
      return null;
    },

    /**
     * Returns false when the turn is gone, or when another one said that the plan costs extra. The one
     * that said so still hears what its last calls gave, and the device ends it then.
     */
    answer: async ({ conversationId }: TurnOf, turnId: string, parts: Array<DownPart>) => {
      const [turn] = await tx.$queryRaw<Array<unknown>>`
        SELECT 1 FROM "turn" t WHERE t."workspace_id" = ${workspaceId}::uuid AND t."id" = ${turnId}::uuid
          AND (paid_refusal(${conversationId}::uuid) IS NULL OR EXISTS (
            SELECT 1 FROM "turn_part" p WHERE p."workspace_id" = t."workspace_id" AND p."turn_id" = t."id"
              AND p."direction" = 'up' AND p."content"->>'kind' = 'refused'))`;
      if (turn) {
        await tx.turnPart.createMany({
          data: parts.map(({ number, result }) => ({
            workspaceId,
            turnId,
            direction: "down" as const,
            number,
            content: storable(result),
          })),
        });
      }
      return turn !== undefined;
    },

    /**
     * The part with this number, or what the device has written of it so far. `isAway` says that
     * nobody heard from the device for a minute, or that it cannot take the turn now. `isLost` says that
     * nothing more can be expected although it is there, also because it came back without the model
     * before the turn began. Null when the turn is gone.
     */
    news: async (turnId: string, number: number) => {
      const [turn] = await tx.$queryRaw<
        Array<{ part: unknown; draft: unknown; isAway: boolean; isLost: boolean }>
      >`
        SELECT p."content" AS "part", t."draft",
          coalesce(d."seen_at", t."created_at") < now() - ${PATIENCE}
            OR (NOT begun."isBegun" AND t."created_at" < now() - ${PATIENCE} AND NOT is_ready(d)) AS "isAway",
          NOT begun."isBegun" AND (t."created_at" < now() - ${PATIENCE}
            OR (is_ready(d) AND NOT offers_model(d."harnesses", t."begin"))) AS "isLost"
        FROM "turn" t
        JOIN "device" d ON d."workspace_id" = t."workspace_id" AND d."id" = t."device_id"
        CROSS JOIN LATERAL (SELECT EXISTS (
          SELECT 1 FROM "turn_part" any_part WHERE any_part."workspace_id" = t."workspace_id"
            AND any_part."turn_id" = t."id" AND any_part."direction" = 'up') AS "isBegun") begun
        LEFT JOIN "turn_part" p ON p."workspace_id" = t."workspace_id" AND p."turn_id" = t."id"
          AND p."direction" = 'up' AND p."number" = ${number}::int
        WHERE t."workspace_id" = ${workspaceId}::uuid AND t."id" = ${turnId}::uuid`;
      if (!turn) {
        return null;
      }
      const written = draft.nullable().parse(turn.draft);
      return {
        part: part.parse(turn.part),
        text: written?.number === number ? written.text : "",
        isAway: turn.isAway,
        isLost: turn.isLost,
      };
    },

    /**
     * The file of a picture for the turn of a run. Null when it is gone, when it is of another thread, or
     * when whoever acts may not see it.
     */
    picture: async (turnId: string, fileId: string) => {
      const [file] = await tx.$queryRaw<Array<{ content: Uint8Array }>>`
        SELECT f."content" FROM "turn" t
        JOIN "run" r ON r."workspace_id" = t."workspace_id" AND r."id" = t."run_id"
        JOIN "file" f ON f."workspace_id" = r."workspace_id" AND f."conversation_id" = r."conversation_id"
        WHERE t."workspace_id" = ${workspaceId}::uuid AND t."id" = ${turnId}::uuid
          AND f."id" = ${fileId}::uuid`;
      return file?.content ?? null;
    },

    /** A run also removes what a worker before had. It never touches a look back, nor the other way. */
    end: (its: TurnOf) =>
      tx.turn.deleteMany({
        where: {
          workspaceId,
          ...ofWhat(its),
          ...("claim" in its && { claim: its.claim < 0 ? its.claim : { gt: 0, lte: its.claim } }),
        },
      }),
  };
}
