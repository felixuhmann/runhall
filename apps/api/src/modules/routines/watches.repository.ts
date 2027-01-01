import { Prisma } from "@company/db";
import type { Transaction } from "@company/db";
import type { Seen } from "../tools/changes.rules.ts";

interface Saw {
  seen: Seen;
  seenAt: Date;
}
export interface Watch {
  start: string;
  every: number;
  /** Whether it looked less often before. */
  isShorter: boolean;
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
      for (const { start, every, isShorter, first } of watches) {
        const nextAt = new Date(now.getTime() + every * 60_000);
        if (first) {
          await tx.routineWatch.createMany({
            data: { ...one(routineId, start), ...first, nextAt },
            skipDuplicates: true,
          });
        }
        if (isShorter) {
          // No look was due so soon before, so none is late.
          await tx.routineWatch.updateMany({ where: one(routineId, start), data: { seenAt: now } });
        }
        await tx.routineWatch.updateMany({
          where: { ...one(routineId, start), nextAt: { gt: nextAt } },
          data: { nextAt },
        });
      }
    },

    /**
     * The next look only remembers what is there, like the first one. For a routine that goes to Trash,
     * where nothing is caught up.
     */
    forget: async (routineId: string) => {
      await tx.routineWatch.updateMany({
        where: { workspaceId, routineId },
        data: { seen: Prisma.JsonNull },
      });
    },

    /** Undefined when another worker has it, and once it is no longer due. */
    lockDue: async (routineId: string, start: string, at: Date) => {
      const [watch] = await tx.$queryRaw<Array<{ seen: unknown }>>`
        SELECT "seen" FROM "routine_watch"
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

    /**
     * What a call of a run made, as hashes. It stays for the looks of all routines here, with no word about
     * which run that was.
     */
    note: async (identities: Array<string>, at: Date) => {
      await tx.routineWrite.createMany({
        data: identities.map((identity) => ({ workspaceId, identity, at })),
        skipDuplicates: true,
      });
    },

    /** Those of these that runs of any routine here made. A server can list an email long after it was sent. */
    written: async (identities: Array<string>) => {
      const rows = await tx.routineWrite.findMany({
        where: { workspaceId, identity: { in: identities } },
        select: { identity: true },
      });
      return rows.map(({ identity }) => identity);
    },
  };
}
