import type { Transaction } from "@company/db";
import { z } from "zod";
import { readPart } from "../domain/turn.ts";
import type { Begin, Part, Refusal, Result } from "../domain/turn.ts";
import type { Claim } from "./run-records.ts";
import { storable } from "./storable.ts";

/** How long a turn waits for a computer that it does not hear from. */
const LOST_AFTER_SECONDS = 60;

export interface DownPart {
  number: number;
  result: Result;
}

const draft = z.object({ number: z.int(), text: z.string() });

/**
 * What a worker and a device tell each other about a run. Whoever acts has to be the person of the
 * device, because nobody else sees any of it.
 */
export function turnRecords(tx: Transaction, workspaceId: string) {
  /** What the device has said in the turn of a run. */
  const left = async (runId: string) => {
    const rows = await tx.turnPart.findMany({
      where: { workspaceId, turn: { runId }, direction: "up" },
      orderBy: { number: "asc" },
    });
    return rows.flatMap(({ content }): Part | Array<Part> => readPart(content) ?? []);
  };

  return {
    left,

    /**
     * Takes the place of the turn that the run had. When the plan or key of the person has just failed
     * there, it says so and begins none. Needs the lock on the run, so that no part comes in between.
     */
    begin: async (
      { runId, claim }: Claim,
      { id, deviceId, begin }: { id: string; deviceId: string; begin: Begin },
    ): Promise<Refusal | null> => {
      const last = (await left(runId)).at(-1);
      if (last?.kind === "refused") {
        return last;
      }
      await tx.turn.deleteMany({ where: { workspaceId, runId } });
      await tx.turn.createMany({
        data: { workspaceId, id, runId, claim, deviceId, begin: storable(begin) },
      });
      return null;
    },

    /** Returns false when the turn is gone. */
    answer: async (turnId: string, parts: Array<DownPart>) => {
      const [turn] = await tx.$queryRaw<Array<unknown>>`
        SELECT 1 FROM "turn" WHERE "workspace_id" = ${workspaceId}::uuid AND "id" = ${turnId}::uuid`;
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
     * The part with this number, or what the device has written of it so far. `isLost` says that
     * nothing more can be expected, also because the device came back without the model before the
     * turn began. Null when the turn is gone.
     */
    news: async (turnId: string, number: number) => {
      const [turn] = await tx.$queryRaw<Array<{ part: unknown; draft: unknown; isLost: boolean }>>`
        SELECT p."content" AS "part", t."draft",
          coalesce(d."seen_at", t."created_at") < now() - make_interval(secs => ${LOST_AFTER_SECONDS}::int)
          OR ((t."created_at" < now() - make_interval(secs => ${LOST_AFTER_SECONDS}::int) OR (
            d."reported_by" = d."connection" AND NOT offers_model(d."harnesses", t."begin")
          )) AND NOT EXISTS (
            SELECT 1 FROM "turn_part" any_part WHERE any_part."workspace_id" = t."workspace_id"
              AND any_part."turn_id" = t."id" AND any_part."direction" = 'up')) AS "isLost"
        FROM "turn" t
        JOIN "device" d ON d."workspace_id" = t."workspace_id" AND d."id" = t."device_id"
        LEFT JOIN "turn_part" p ON p."workspace_id" = t."workspace_id" AND p."turn_id" = t."id"
          AND p."direction" = 'up' AND p."number" = ${number}::int
        WHERE t."workspace_id" = ${workspaceId}::uuid AND t."id" = ${turnId}::uuid`;
      if (!turn) {
        return null;
      }
      const written = draft.nullable().parse(turn.draft);
      return {
        part: readPart(turn.part),
        text: written?.number === number ? written.text : "",
        isLost: turn.isLost,
      };
    },

    end: ({ runId, claim }: Claim) =>
      tx.turn.deleteMany({ where: { workspaceId, runId, claim: { lte: claim } } }),
  };
}
