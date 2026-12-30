import { Prisma } from "@company/db";
import type { Transaction } from "@company/db";
import type { RunState, Starts } from "../domain/routine.ts";

type Row = Prisma.RoutineModel;
export type RoutineRow = Omit<Row, "workspaceId" | "createdAt">;

interface RunRow {
  id: string;
  conversationId: string;
  dueAt: Date;
  startedBy: "time" | "hand";
  state: RunState;
  /** The newest run of a model in its thread that still belongs to it. */
  latestId: string;
}

const COLUMNS = Prisma.sql`"id", "agent_id" AS "agentId", "agent_kind"::text AS "agentKind",
  "private_to" AS "privateTo", "owner_id" AS "ownerId", "name", "instruction", "when", "state"::text, "next_at" AS "nextAt"`;

/**
 * The routines that whoever acts can see, inside one transaction. Row-level security leaves out all
 * others, and the runs whose threads they cannot open.
 */
export function routineRecords(tx: Transaction, workspaceId: string) {
  const isRoutine = (id: string) =>
    Prisma.sql`"workspace_id" = ${workspaceId}::uuid AND "id" = ${id}::uuid`;

  return {
    of: (agentId: string) =>
      tx.$queryRaw<Array<RoutineRow>>`
        SELECT ${COLUMNS} FROM "routine"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "agent_id" = ${agentId}::uuid
        ORDER BY lower("name"), "id"`,

    find: async (id: string) => {
      const [routine] = await tx.$queryRaw<
        Array<RoutineRow>
      >`SELECT ${COLUMNS} FROM "routine" WHERE ${isRoutine(id)}`;
      return routine;
    },

    /** The same, and it stays as it is until the transaction ends. */
    lock: async (id: string) => {
      const [routine] = await tx.$queryRaw<
        Array<RoutineRow>
      >`SELECT ${COLUMNS} FROM "routine" WHERE ${isRoutine(id)} FOR UPDATE`;
      return routine;
    },

    /** Undefined when another worker has it, and once it is no longer due. */
    lockDue: async (id: string, at: Date) => {
      const [routine] = await tx.$queryRaw<Array<RoutineRow & { nextAt: Date }>>`
        SELECT ${COLUMNS} FROM "routine" WHERE ${isRoutine(id)} AND "next_at" <= ${at}
        FOR UPDATE SKIP LOCKED`;
      return routine;
    },

    create: async ({ when, ...routine }: Omit<RoutineRow, "when"> & { when: Starts }) => {
      await tx.routine.createMany({ data: { workspaceId, ...routine, when } });
    },

    /** Needs `lock` or `lockDue`. */
    change: async (
      id: string,
      { when, ...data }: Partial<Omit<RoutineRow, "id" | "when">> & { when?: Starts },
    ) => {
      await tx.routine.updateMany({
        where: { workspaceId, id },
        data: { ...data, ...(when && { when }) },
      });
    },

    remove: async (id: string) => {
      await tx.routine.deleteMany({ where: { workspaceId, id } });
    },

    /** What one person has an agent do for them alone. */
    removeOf: async (userId: string, agentId: string) => {
      await tx.routine.deleteMany({ where: { workspaceId, agentId, privateTo: userId } });
    },

    addRun: async (run: Omit<Prisma.RoutineRunCreateManyInput, "workspaceId">) => {
      await tx.routineRun.createMany({ data: { workspaceId, ...run } });
    },

    hasRun: async (routineId: string, id: string) =>
      (await tx.routineRun.count({ where: { workspaceId, routineId, id } })) > 0,

    /**
     * The newest first. How each went is read from its thread: from the last run of a model that
     * belongs to it, its cards and its tasks. What a person began there later does not count. With
     * `privateTo`, only those whose threads this person can open, or everyone when it is null.
     */
    runs: (routineId: string, limit: number, seenBy?: { privateTo: string | null }) =>
      tx.$queryRaw<Array<RunRow>>`
        SELECT s."id", s."conversation_id" AS "conversationId", s."due_at" AS "dueAt",
          s."started_by"::text AS "startedBy", latest."id" AS "latestId",
          CASE
            WHEN latest."status" IN ('queued', 'running') THEN 'working'
            WHEN latest."status" <> 'complete' THEN latest."status"::text
            WHEN EXISTS (
              SELECT 1 FROM "request" q
              JOIN "run" r ON r."workspace_id" = q."workspace_id" AND r."id" = q."run_id"
              WHERE q."workspace_id" = s."workspace_id" AND q."conversation_id" = s."conversation_id"
                AND q."state" = 'open' AND r."routine_id" = s."routine_id"
            ) THEN 'waits'
            ELSE coalesce((
              SELECT CASE WHEN bool_or(t."state" <> 'waiting') THEN 'working' ELSE 'waits' END FROM "task" t
              JOIN "run" r ON r."workspace_id" = t."workspace_id" AND r."id" = t."caller_run_id"
              WHERE t."workspace_id" = s."workspace_id" AND t."caller_conversation_id" = s."conversation_id"
                AND t."reported_at" IS NULL AND r."routine_id" = s."routine_id"
              HAVING count(*) > 0
            ), 'done')
          END AS "state"
        FROM "routine_run" s
        JOIN LATERAL (
          SELECT r."id", r."status" FROM "run" r
          WHERE r."workspace_id" = s."workspace_id" AND r."conversation_id" = s."conversation_id"
            AND r."routine_id" = s."routine_id"
          ORDER BY r."created_at" DESC LIMIT 1
        ) latest ON true
        WHERE s."workspace_id" = ${workspaceId}::uuid AND s."routine_id" = ${routineId}::uuid
          AND ${
            seenBy
              ? Prisma.sql`EXISTS (
                  SELECT 1 FROM "conversation" c
                  WHERE c."workspace_id" = s."workspace_id" AND c."id" = s."conversation_id"
                    AND (c."private_to" IS NULL OR c."private_to" = ${seenBy.privateTo}::uuid)
                )`
              : Prisma.sql`true`
          }
        ORDER BY s."due_at" DESC, s."id" LIMIT ${limit}`,

    /** Whether this time already had its run, also one that whoever acts cannot see. */
    hasRunAt: async (routineId: string, dueAt: Date) => {
      const [row] = await tx.$queryRaw<
        [{ has: boolean }]
      >`SELECT routine_ran(${routineId}::uuid, ${dueAt}::timestamptz) AS "has"`;
      return row.has;
    },

    /**
     * The threads in which its runs or their tasks work now, also those that whoever acts cannot see.
     * Make sure first that they can see the routine.
     */
    workingIn: async (routineId: string) => {
      const rows = await tx.$queryRaw<
        Array<{ conversationId: string }>
      >`SELECT * FROM routine_work(${routineId}::uuid)`;
      return rows.map(({ conversationId }) => conversationId);
    },

    /** Whether a person said something to the agent here since a run of the routine gave it work. */
    hasPerson: async (conversationId: string, routineId: string) => {
      const [row] = await tx.$queryRaw<[{ has: boolean }]>`
        SELECT EXISTS (
          SELECT 1 FROM "event" e
          JOIN "run" r ON r."workspace_id" = e."workspace_id" AND r."id" = e."run_id"
          WHERE e."workspace_id" = ${workspaceId}::uuid AND e."conversation_id" = ${conversationId}::uuid
            AND r."routine_id" = ${routineId}::uuid AND e."content"->>'for' IS NULL AND (
              (e."kind" IN ('message', 'continued') AND e."content"->>'text' IS NOT NULL)
              OR (e."kind" = 'decided' AND e."content"->'decision'->>'kind' = 'answer')
            ) AND e."position" > (
              SELECT max(began."position") FROM "event" began
              WHERE began."workspace_id" = e."workspace_id" AND began."conversation_id" = e."conversation_id" AND (
                began."kind" IN ('routine', 'task')
                OR (began."kind" = 'question' AND began."content"->>'for' IS NOT NULL)
              )
            )
        ) AS "has"`;
      return row.has;
    },
  };
}
