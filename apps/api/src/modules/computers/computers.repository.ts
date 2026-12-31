import { Prisma } from "@company/db";
import type { ComputerProblem, Database, Transaction } from "@company/db";
import type { Queue } from "../../platform/queue.ts";

/** Whose computer it is. `userId` is null for that of a public agent. */
export interface Place {
  workspaceId: string;
  agentId: string;
  userId: string | null;
}

/** Row-level security shows whoever acts only the computers they work on. */
export function computerRecords(tx: Transaction, workspaceId: string, queue: Queue) {
  const find = ({ agentId, userId }: Place) =>
    tx.computer.findFirst({ where: { workspaceId, agentId, userId } });
  const change = (
    where: Prisma.ComputerWhereInput & { id: string },
    data: Prisma.ComputerUpdateManyMutationInput,
  ) => tx.computer.updateMany({ where: { workspaceId, ...where }, data });

  const findOrCreate = async (place: Place) => {
    const { agentId, userId } = place;
    const known = await find(place);
    if (known) {
      return known;
    }
    await tx.computer.createMany({
      data: { workspaceId, agentId, agentKind: userId === null ? "public" : "private", userId },
      skipDuplicates: true,
    });
    return tx.computer.findFirstOrThrow({ where: { workspaceId, agentId, userId } });
  };

  return {
    find,
    findOrCreate,

    get: (id: string) => tx.computer.findUnique({ where: { workspaceId_id: { workspaceId, id } } }),

    /** It has a new and empty volume. */
    saveHome: (id: string, homeCreatedAt: Date) =>
      change({ id, homeCreatedAt: null }, { homeCreatedAt }),

    /** Returns false when a person has given it another home by now. */
    saveAwake: async (id: string, homeCreatedAt: Date, port: number) =>
      (await change({ id, homeCreatedAt }, { port, problem: null })).count === 1,

    /** Changes nothing when a person has given it another home by now. */
    saveLost: (id: string, homeCreatedAt: Date) =>
      change({ id, homeCreatedAt }, { problem: "lost" }),

    saveProblem: (id: string, problem: ComputerProblem) => change({ id }, { problem }),

    /** Adds one job, however often a person asks before a worker is done with it. */
    askToWake: async (place: Place) => {
      const { id } = await findOrCreate(place);
      const askedAt = new Date();
      const { count } = await change({ id, askedAt: null }, { askedAt, problem: null });
      if (count === 1) {
        await queue.addWake(tx, { ...place, id, askedAt: askedAt.toISOString() });
      }
    },

    /** The worker is done with this request, whether it woke up or not. */
    endAsking: (id: string, askedAt: Date) => change({ id, askedAt }, { askedAt: null }),

    /** Gives a lost computer a new home the next time it wakes up. Returns whether it was lost. */
    forgetHome: async ({ agentId, userId }: Place) => {
      const { count } = await tx.computer.updateMany({
        where: { workspaceId, agentId, userId, problem: "lost" },
        data: { homeCreatedAt: null, problem: null },
      });
      return count === 1;
    },

    /**
     * Ends the commands that runs started since then, in one thread or in all Only me threads of a
     * person. One that starts later finds its run stopped. Nothing runs on a computer that sleeps.
     */
    endCommands: async (
      threads: { conversationId: string } | { privateTo: string },
      since: Date,
    ) => {
      const rows = await tx.$queryRaw<Array<{ id: string; port: number; runIds: Array<string> }>>`
        SELECT p."id", p."port", array_agg(DISTINCT e."run_id"::text) AS "runIds"
        FROM "event" e
        JOIN "conversation" c ON c."workspace_id" = e."workspace_id" AND c."id" = e."conversation_id"
        JOIN "computer" p ON p."workspace_id" = e."workspace_id" AND p."agent_id" = c."agent_id"
          AND p."id"::text = e."content"->'detail'->>'computerId'
        WHERE e."workspace_id" = ${workspaceId}::uuid AND e."kind" = 'sent' AND p."port" IS NOT NULL
          AND e."created_at" > ${since}
          AND ${
            "conversationId" in threads
              ? Prisma.sql`c."id" = ${threads.conversationId}::uuid`
              : Prisma.sql`c."private_to" = ${threads.privateTo}::uuid`
          }
        GROUP BY p."id", p."port"`;
      for (const { id, port, runIds } of rows) {
        await queue.addEnding(tx, { computerId: id, port, runIds });
      }
    },

    /** A worker removes the container and the volume once the row is gone. */
    remove: ({ agentId, userId }: Omit<Place, "workspaceId">) =>
      tx.computer.deleteMany({ where: { workspaceId, agentId, userId } }),
  };
}

/** What the worker asks about computers of every workspace. */
export function computerLookups(db: Database) {
  return {
    /** Those of these computers that still exist, in any workspace. */
    existing: async (ids: Array<string>) => {
      const rows = await db.$queryRaw<
        Array<{ id: string }>
      >`SELECT existing_computers(${ids}::uuid[]) AS "id"`;
      return new Set(rows.map(({ id }) => id));
    },
  };
}
