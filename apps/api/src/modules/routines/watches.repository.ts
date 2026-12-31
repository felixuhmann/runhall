import { Prisma } from "@company/db";
import type { Transaction } from "@company/db";
import type { Seen, Written } from "../tools/changes.rules.ts";

interface Saw {
  seen: Seen;
  seenAt: Date;
}
export interface Watch {
  start: string;
  every: number;
  /** What it saw when it was saved. Null when it was there before, and then it keeps what it saw. */
  first: (Saw & { server: string }) | null;
}

/** What the routines that whoever acts can see look at, and what they saw there last. */
export function watchRecords(tx: Transaction, workspaceId: string) {
  const one = (routineId: string, start: string) => ({ workspaceId, routineId, start });
  return {
    /** The starts of a routine that have seen something. */
    startsOf: async (routineId: string) =>
      (
        await tx.routineWatch.findMany({
          where: { workspaceId, routineId },
          select: { start: true },
        })
      ).map(({ start }) => start),

    /** These and no others. Needs the lock on the routine. */
    keep: async (routineId: string, watches: Array<Watch>, now: Date) => {
      await tx.routineWatch.deleteMany({
        where: { workspaceId, routineId, start: { notIn: watches.map(({ start }) => start) } },
      });
      for (const { start, every, first } of watches) {
        const nextAt = new Date(now.getTime() + every * 60_000);
        if (first) {
          await tx.routineWatch.createMany({
            data: { ...one(routineId, start), ...first, nextAt },
            skipDuplicates: true,
          });
        }
        await tx.routineWatch.updateMany({
          where: { ...one(routineId, start), nextAt: { gt: nextAt } },
          data: { nextAt },
        });
      }
    },

    /** Undefined when another worker has it, and once it is no longer due. */
    lockDue: async (routineId: string, start: string, at: Date) => {
      const [watch] = await tx.$queryRaw<Array<Saw>>`
        SELECT "seen", "seen_at" AS "seenAt" FROM "routine_watch"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "routine_id" = ${routineId}::uuid
          AND "start" = ${start} AND "next_at" <= ${at} FOR UPDATE SKIP LOCKED`;
      return watch;
    },

    /** The look that this worker began. Undefined when it took too long and another one has it now. */
    lockHeld: async (routineId: string, start: string, nextAt: Date) => {
      const [watch] = await tx.$queryRaw<Array<{ failures: number; problem: unknown }>>`
        SELECT "failures", "problem" FROM "routine_watch"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "routine_id" = ${routineId}::uuid
          AND "start" = ${start} AND "next_at" = ${nextAt} FOR UPDATE`;
      return watch;
    },

    /** Needs the lock on it. */
    change: async (
      routineId: string,
      start: string,
      {
        problem,
        ...data
      }: Partial<Saw> & {
        nextAt: Date;
        failures?: number;
        problem?: { reason: string; at: string } | null;
      },
    ) => {
      await tx.routineWatch.updateMany({
        where: one(routineId, start),
        data: { ...data, ...(problem !== undefined && { problem: problem ?? Prisma.DbNull }) },
      });
    },

    /** Whoever resumes a routine wants to hear at once what came meanwhile. */
    lookNow: async (routineId: string, nextAt: Date) => {
      await tx.routineWatch.updateMany({ where: { workspaceId, routineId }, data: { nextAt } });
    },

    /** Those of these IDs that runs of any routine here wrote since then, with no word about which. */
    written: (ids: Array<string>, since: Date, reads: Array<string>): Promise<Written> =>
      tx.$queryRaw<Array<Written[number]>>`
        SELECT * FROM written_by_routines(${ids}::text[], ${since}::timestamptz, ${reads}::text[])`,
  };
}
