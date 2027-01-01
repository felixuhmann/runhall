import { Prisma } from "@company/db";
import type { Transaction } from "@company/db";
import type { HistoryPlace } from "@company/shared";
import { closeToBest, foundIn, ranked, rankedBy } from "../../database/ranking.ts";
import type { Wanted } from "../../database/ranking.ts";
import { WAITS_FOR_DEVICE } from "../threads/threads.repository.ts";
import { eventRecords, NAMED_STARTS } from "./events.repository.ts";
import type { MissedBecause, Outcome, PausedBecause, RunState } from "./routines.rules.ts";

type Row = Prisma.RoutineModel;
type Saved = Omit<Row, "workspaceId" | "createdAt" | "trashedAt">;
/** Whose routine it is and where it answers stays, and the database refuses to change it. */
type Changeable = Omit<
  Saved,
  "id" | "agentId" | "agentKind" | "privateTo" | "ownerId" | "answersIn"
>;
/** How Prisma takes a column with JSON, where null could also be a value in it. */
const orNothing = (value: Prisma.JsonValue) => value ?? Prisma.DbNull;
interface Named {
  id: string;
  name: string;
}
/**
 * `computer` is the name of the one that it runs on, which only its person sees and no agent. `alsoHear`
 * are those whom someone chose by name, also one who can no longer use its agent.
 */
export type RoutineRow = Saved & { computer: string | null; alsoHear: Array<Named> };
/** One as a person sees it, and up to when they have seen its trouble. */
export type SeenRoutine = RoutineRow & {
  agent: Named & { face: string };
  pauser: Named | null;
  readAt: Date | null;
  /** When it last really looked for something new, for each start with which it can look. */
  looked: unknown;
  /** Why it cannot look, for each start with which it cannot. */
  blind: unknown;
};

export interface RunRow {
  id: string;
  routineId: string;
  /** Null for a time that brought no run. */
  conversationId: string | null;
  dueAt: Date;
  startedBy: "time" | "hand" | "event" | "change";
  /** As `happened` in the contract. Null for a time or a person, and without a run. */
  happened: unknown;
  /** How many things were new. Null unless that started it. */
  news: number | null;
  state: RunState;
  /** Why it failed, as `pauseReason` in the contract. */
  reason: unknown;
  /** Null unless it was missed. */
  missedBecause: MissedBecause | null;
  /** Whether it waits for a computer, and the name of the one it waits for or that was away. */
  isAway: boolean;
  computer: string | null;
  /** When it had its outcome or failed, or else when it began. */
  at: Date;
  /** The newest run of a model in its thread that still belongs to it. Null without a thread. */
  latestId: string | null;
}

const COLUMNS = Prisma.sql`"id", "agent_id" AS "agentId", "agent_kind"::text AS "agentKind",
  "private_to" AS "privateTo", "owner_id" AS "ownerId", "name", "instruction", ${NAMED_STARTS} AS "when", "state"::text,
  "state_at" AS "stateAt", "listens_since" AS "listensSince", "paused_because" AS "pausedBecause", "paused_by" AS "pausedBy",
  "next_at" AS "nextAt",
  "answers_in" AS "answersIn", "runs_left" AS "runsLeft",
  "device_id" AS "deviceId", "harness", "model", "unavailable", "revision", (
    SELECT d."name" FROM "device" d
    WHERE d."workspace_id" = "routine"."workspace_id" AND d."id" = "routine"."device_id"
  ) AS "computer", (
    SELECT coalesce(json_agg(json_build_object('id', u."id", 'name', u."name") ORDER BY u."name", u."id"), '[]')
    FROM "routine_owner" o JOIN "user" u ON u."id" = o."user_id"
    WHERE o."workspace_id" = "routine"."workspace_id" AND o."routine_id" = "routine"."id"
  ) AS "alsoHear"`;

/** Also of someone who left. */
const personNamed = (id: Prisma.Sql) => Prisma.sql`(
  SELECT json_build_object('id', a."id", 'name', u."name") FROM "actor" a JOIN "user" u ON u."id" = a."user_id"
  WHERE a."workspace_id" = "routine"."workspace_id" AND a."id" = ${id}
)`;

/**
 * How these rows of `routine_run` went, the newest first. It is their outcome, or else read from the
 * thread: from the last run of a model that belongs to it, its cards and its tasks. What a person began
 * there later does not count.
 */
export const described = (rows: Prisma.Sql) => Prisma.sql`
  SELECT s."id", s."routine_id" AS "routineId", s."conversation_id" AS "conversationId", s."due_at" AS "dueAt",
    s."started_by"::text AS "startedBy", latest."id" AS "latestId", began."happened", began."news",
    CASE
      WHEN s."outcome" IS NOT NULL THEN s."outcome"->>'kind'
      WHEN latest."isAway" THEN 'waits'
      WHEN latest."status" IN ('queued', 'running') THEN 'working'
      WHEN latest."status" = 'paused' THEN 'failed'
      WHEN latest."status" = 'stopped' THEN 'stopped'
      WHEN below."areWorking" THEN 'working'
      WHEN below."reason" IS NOT NULL THEN 'failed'
      WHEN below."areOpen" OR EXISTS (
        SELECT 1 FROM "request" q
        JOIN "run" r ON r."workspace_id" = q."workspace_id" AND r."id" = q."run_id"
        WHERE q."workspace_id" = s."workspace_id" AND q."conversation_id" = s."conversation_id"
          AND q."state" = 'open' AND r."routine_run_id" = s."id"
      ) THEN 'waits'
      ELSE 'done'
    END AS "state",
    coalesce(s."outcome"->'reason', latest."reason", below."reason") AS "reason",
    s."outcome"->>'because' AS "missedBecause",
    s."outcome" IS NULL AND (latest."isAway" OR coalesce(below."areAway" AND NOT below."areWorking", false)) AS "isAway",
    -- Not a join, which can read every thread once for each routine.
    (
      SELECT d."name" FROM "conversation" c
      JOIN "device" d ON d."workspace_id" = c."workspace_id" AND d."id" = c."device_id"
      WHERE c."workspace_id" = s."workspace_id" AND c."id" = s."conversation_id"
    ) AS "computer",
    coalesce(s."ended_at", latest."paused_at", below."paused_at", s."created_at") AS "at"
  FROM (${rows}) s
  LEFT JOIN LATERAL (
    SELECT e."content"->'happened' AS "happened",
      jsonb_array_length(e."content"->'news'->'entries') + (e."content"->'news'->>'more')::int AS "news"
    FROM "event" e
    WHERE e."workspace_id" = s."workspace_id" AND e."conversation_id" = s."conversation_id"
      AND e."run_id" = s."id" AND e."kind" = 'routine' LIMIT 1
  ) began ON true
  LEFT JOIN LATERAL (
    SELECT r."id", r."status", r."reason", r."paused_at", ${WAITS_FOR_DEVICE} AS "isAway" FROM "run" r
    WHERE r."workspace_id" = s."workspace_id" AND r."conversation_id" = s."conversation_id"
      AND r."routine_run_id" = s."id"
    ORDER BY r."created_at" DESC LIMIT 1
  ) latest ON true
  CROSS JOIN LATERAL (
    SELECT count(*) > 0 AS "areOpen", bool_or(t."state" <> 'waiting' AND own."isAway" IS NOT TRUE) AS "areWorking",
      bool_or(own."isAway") AS "areAway", max(own."paused_at") AS "paused_at",
      (array_agg(t."waiting_for") FILTER (WHERE t."state" = 'waiting' AND t."waiting_for" <> '"request"'))[1] AS "reason"
    FROM "task" t
    JOIN "run" caller ON caller."workspace_id" = t."workspace_id" AND caller."id" = t."caller_run_id"
    LEFT JOIN LATERAL (
      SELECT ${WAITS_FOR_DEVICE} AS "isAway", r."paused_at" FROM "run" r
      WHERE r."workspace_id" = t."workspace_id" AND r."conversation_id" = t."conversation_id"
      ORDER BY r."created_at" DESC LIMIT 1
    ) own ON true
    WHERE t."workspace_id" = s."workspace_id" AND t."caller_conversation_id" = s."conversation_id"
      AND t."reported_at" IS NULL AND caller."routine_run_id" = s."id"
  ) below
  ORDER BY s."due_at" DESC, s."id"`;

/** What anyone reads or changes here is not in Trash, except where a name says so. */
const LIVE = Prisma.sql`"trashed_at" IS NULL`;
const FACE = Prisma.sql`(
  SELECT json_build_object('id', a."id", 'name', a."name", 'face', a."face") FROM "actor" a
  WHERE a."workspace_id" = "routine"."workspace_id" AND a."id" = "routine"."agent_id"
)`;

/**
 * The routines that whoever acts can see, inside one transaction, each with all its runs. Row-level
 * security leaves out all others.
 */
export function routineRecords(tx: Transaction, workspaceId: string) {
  const isRoutine = (id: string) =>
    Prisma.sql`"workspace_id" = ${workspaceId}::uuid AND "id" = ${id}::uuid`;
  const seen = (userId: string, which: Prisma.Sql) =>
    tx.$queryRaw<Array<SeenRoutine>>`
      SELECT ${COLUMNS}, ${FACE} AS "agent", ${personNamed(Prisma.sql`"routine"."paused_by"`)} AS "pauser", (
        SELECT r."read_at" FROM "routine_read" r
        WHERE r."workspace_id" = "routine"."workspace_id" AND r."routine_id" = "routine"."id"
          AND r."user_id" = ${userId}::uuid
      ) AS "readAt", (
        SELECT coalesce(jsonb_agg(jsonb_build_object(
          'start', w."start", 'failures', w."failures", 'at', to_char(w."seen_at" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
        )), '[]') FROM "routine_watch" w
        WHERE w."workspace_id" = "routine"."workspace_id" AND w."routine_id" = "routine"."id" AND w."problem" IS NULL
      ) AS "looked", (
        SELECT coalesce(jsonb_agg(w."problem"), '[]') FROM "routine_watch" w
        WHERE w."workspace_id" = "routine"."workspace_id" AND w."routine_id" = "routine"."id" AND w."problem" IS NOT NULL
      ) AS "blind"
      FROM "routine" WHERE "workspace_id" = ${workspaceId}::uuid AND ${LIVE} AND ${which}
      ORDER BY lower("name"), "id"`;

  return {
    ...eventRecords(tx, workspaceId),

    of: (agentId: string) =>
      tx.$queryRaw<Array<RoutineRow>>`
        SELECT ${COLUMNS} FROM "routine"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "agent_id" = ${agentId}::uuid AND ${LIVE}
        ORDER BY lower("name"), "id"`,

    find: async (id: string) => {
      const [routine] = await tx.$queryRaw<
        Array<RoutineRow>
      >`SELECT ${COLUMNS} FROM "routine" WHERE ${isRoutine(id)} AND ${LIVE}`;
      return routine;
    },

    /** The same, and it stays as it is until the transaction ends. */
    lock: async (id: string) => {
      const [routine] = await tx.$queryRaw<
        Array<RoutineRow>
      >`SELECT ${COLUMNS} FROM "routine" WHERE ${isRoutine(id)} AND ${LIVE} FOR UPDATE`;
      return routine;
    },

    /** Undefined when someone else has it. */
    lockFree: async (id: string) => {
      const [routine] = await tx.$queryRaw<
        Array<RoutineRow>
      >`SELECT ${COLUMNS} FROM "routine" WHERE ${isRoutine(id)} FOR UPDATE SKIP LOCKED`;
      return routine;
    },

    /** Undefined when another worker has it, and once it is no longer due. */
    lockDue: async (id: string, at: Date) => {
      const [routine] = await tx.$queryRaw<Array<RoutineRow & { nextAt: Date }>>`
        SELECT ${COLUMNS} FROM "routine" WHERE ${isRoutine(id)} AND "next_at" <= ${at}
        FOR UPDATE SKIP LOCKED`;
      return routine;
    },

    /** Returns whether its ID was free. */
    create: async (routine: Omit<Prisma.RoutineCreateManyInput, "workspaceId">) => {
      const { count } = await tx.routine.createMany({
        data: { workspaceId, ...routine },
        skipDuplicates: true,
      });
      return count === 1;
    },

    /** These people and nobody else hear of it besides its owner. */
    setAlsoHear: async (routineId: string, userIds: Array<string>) => {
      await tx.routineOwner.deleteMany({
        where: { workspaceId, routineId, userId: { notIn: userIds } },
      });
      await tx.routineOwner.createMany({
        data: userIds.map((userId) => ({ workspaceId, routineId, userId })),
        skipDuplicates: true,
      });
    },

    /** These starts with what their filters name as it is called now, null once that is gone. */
    named: async (starts: Prisma.InputJsonValue) => {
      const [row] = await tx.$queryRaw<Array<{ when: unknown }>>`
        SELECT ${NAMED_STARTS} AS "when"
        FROM (SELECT ${workspaceId}::uuid AS "workspace_id", ${JSON.stringify(starts)}::jsonb AS "when") "routine"`;
      return row?.when;
    },

    /** Needs one of the locks. */
    change: async (
      id: string,
      { when, pausedBecause, unavailable, ...data }: Partial<Changeable>,
    ) => {
      await tx.routine.updateMany({
        where: { workspaceId, id },
        data: {
          ...data,
          ...(when && { when }),
          ...(pausedBecause !== undefined && { pausedBecause: orNothing(pausedBecause) }),
          ...(unavailable !== undefined && { unavailable: orNothing(unavailable) }),
        },
      });
    },

    /** Because its runs failed. Needs one of the locks. */
    pause: async (id: string, because: PausedBecause, stateAt: Date) => {
      await tx.routine.updateMany({
        where: { workspaceId, id },
        data: { state: "paused", stateAt, pausedBecause: because, nextAt: null },
      });
    },

    /** Those in Trash, the last one first. */
    trashed: () =>
      tx.$queryRaw<
        Array<Named & { agent: SeenRoutine["agent"]; isShared: boolean; trashedAt: Date }>
      >`
        SELECT "id", "name", ${FACE} AS "agent", "private_to" IS NULL AS "isShared", "trashed_at" AS "trashedAt"
        FROM "routine" WHERE "workspace_id" = ${workspaceId}::uuid AND NOT ${LIVE}
        ORDER BY "trashed_at" DESC, "id"`,

    /** The database refuses to move one there that is on. */
    setTrashedAt: async (id: string, trashedAt: Date | null) => {
      await tx.routine.updateMany({ where: { workspaceId, id }, data: { trashedAt } });
    },

    /** What one person has an agent do for them alone, also in Trash. */
    removeOf: async (userId: string, agentId: string) => {
      await tx.routine.deleteMany({ where: { workspaceId, agentId, privateTo: userId } });
    },

    addRun: async (run: Omit<Prisma.RoutineRunCreateManyInput, "workspaceId">) => {
      await tx.routineRun.createMany({ data: { workspaceId, ...run } });
    },

    hasRun: async (routineId: string, id: string) =>
      (await tx.routineRun.count({ where: { workspaceId, routineId, id } })) > 0,

    /** Needs the access of whoever reads in its thread. */
    end: async (id: string, outcome: Outcome, endedAt: Date) => {
      await tx.routineRun.updateMany({ where: { workspaceId, id }, data: { outcome, endedAt } });
    },

    run: async (id: string) => {
      const [run] = await tx.$queryRaw<Array<RunRow>>`${described(Prisma.sql`
        SELECT * FROM "routine_run" WHERE ${isRoutine(id)}`)}`;
      return run;
    },

    /** All that came, or those after `before`, the newest first. Of the same time the lower ID is first. */
    runs: (routineId: string, limit: number, before: HistoryPlace | null = null) =>
      tx.$queryRaw<Array<RunRow>>`${described(Prisma.sql`
        SELECT * FROM "routine_run"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "routine_id" = ${routineId}::uuid
          ${
            before
              ? Prisma.sql`AND ("due_at" < ${before.dueAt}::timestamptz
                  OR ("due_at" = ${before.dueAt}::timestamptz AND "id" > ${before.id}::uuid))`
              : Prisma.empty
          }
        ORDER BY "due_at" DESC, "id" LIMIT ${limit}`)}`,

    /**
     * What each of these runs told its people, and the seconds that its agent was at it. A run of a model
     * ends with its last event, and the next one begins after an answer or a task.
     */
    work: (ids: Array<string>) =>
      tx.$queryRaw<Array<{ id: string; line: string | null; tookSeconds: number | null }>>`
        SELECT s."id", (
          SELECT e."content"->'output'->>'line' FROM "event" e
          JOIN "run" r ON r."workspace_id" = e."workspace_id" AND r."id" = e."run_id"
          WHERE e."workspace_id" = s."workspace_id" AND e."conversation_id" = s."conversation_id"
            AND e."kind" = 'result' AND e."content"->>'tool' = 'flag_result'
            AND e."content"->'output'->>'line' IS NOT NULL AND r."routine_run_id" = s."id"
          ORDER BY e."position" DESC LIMIT 1
        ) AS "line", (
          SELECT sum(extract(epoch FROM ended."at" - r."created_at"))::float8 FROM "run" r
          CROSS JOIN LATERAL (
            SELECT max(e."created_at") AS "at" FROM "event" e
            WHERE e."workspace_id" = r."workspace_id" AND e."conversation_id" = r."conversation_id"
              AND e."run_id" = r."id"
          ) ended
          WHERE r."workspace_id" = s."workspace_id" AND r."conversation_id" = s."conversation_id"
            AND r."routine_run_id" = s."id"
        ) AS "tookSeconds"
        FROM "routine_run" s WHERE s."workspace_id" = ${workspaceId}::uuid AND s."id" = ANY(${ids}::uuid[])`,

    /** The newest one that has a thread. */
    last: async (routineId: string) => {
      const [run] = await tx.$queryRaw<Array<RunRow>>`${described(Prisma.sql`
        SELECT * FROM "routine_run"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "routine_id" = ${routineId}::uuid
          AND "conversation_id" IS NOT NULL
        ORDER BY "due_at" DESC, "id" LIMIT 1`)}`;
      return run;
    },

    /**
     * The last ones of each routine, at most `limit`, without the times that were skipped or missed. Also
     * what was found missed last, however long ago. A run that waited can be missed long after its time.
     */
    recent: (routineIds: Array<string>, limit: number) =>
      tx.$queryRaw<Array<RunRow>>`${described(Prisma.sql`
        SELECT s.* FROM unnest(${routineIds}::uuid[]) chosen("id") CROSS JOIN LATERAL (
          (
            SELECT * FROM "routine_run" r
            WHERE r."workspace_id" = ${workspaceId}::uuid AND r."routine_id" = chosen."id"
              AND (r."outcome"->>'kind' IN ('skipped', 'missed')) IS NOT TRUE
            ORDER BY r."due_at" DESC, r."id" LIMIT ${limit}
          )
          UNION ALL
          (
            SELECT * FROM "routine_run" r
            WHERE r."workspace_id" = ${workspaceId}::uuid AND r."routine_id" = chosen."id"
              AND r."outcome"->>'kind' = 'missed'
            ORDER BY r."ended_at" DESC, r."id" LIMIT 1
          )
        ) s`)}`,

    /** Those that fit best by name and instruction, with the passage that does. */
    search: (wanted: Wanted, limit: number) =>
      rankedBy(
        tx,
        () => tx.$queryRaw<
          Array<Named & { agent: SeenRoutine["agent"]; text: string; found: Array<string> }>
        >`
        WITH ${ranked(wanted, {
          seen: Prisma.sql`SELECT "id" FROM "routine" WHERE "workspace_id" = ${workspaceId}::uuid AND ${LIVE}`,
          of: "routine_id",
        })}
        SELECT "routine"."id", "routine"."name", ${FACE} AS "agent", p."text", ${foundIn} AS "found" FROM best
        JOIN "routine" ON "routine"."workspace_id" = ${workspaceId}::uuid AND "routine"."id" = best."owner"
        JOIN "passage" p ON p."workspace_id" = ${workspaceId}::uuid AND p."id" = best."passage"
        WHERE ${closeToBest(Prisma.sql`best`)}
        ORDER BY best."fit" DESC, "routine"."id" LIMIT ${limit}`,
      ),

    names: (ids: Array<string>) =>
      tx.routine.findMany({
        where: { workspaceId, id: { in: ids }, trashedAt: null },
        select: { id: true, name: true },
      }),

    /** Those of them that are a routine which the acting person sees, also in Trash. */
    here: async (ids: Array<string>) => {
      const found = await tx.routine.findMany({
        where: { workspaceId, id: { in: ids } },
        select: { id: true },
      });
      return found.map(({ id }) => id);
    },

    /** Those that this person sees, by name, or only one of them. */
    seenBy: (userId: string, id?: string) =>
      seen(userId, id ? Prisma.sql`"id" = ${id}::uuid` : Prisma.sql`true`),

    /** Those whose trouble falls to this person. */
    ownedBy: (userId: string) =>
      seen(userId, Prisma.sql`${userId}::uuid IN (SELECT routine_owners("id"))`),

    /** To whom its trouble falls: whoever asked for it first, and then the others by name. */
    owners: (id: string) =>
      tx.$queryRaw<Array<Named>>`
        SELECT u."id", u."name" FROM "routine" JOIN "user" u ON u."id" IN (SELECT routine_owners("routine"."id"))
        WHERE "routine"."workspace_id" = ${workspaceId}::uuid AND "routine"."id" = ${id}::uuid
        ORDER BY u."id" = "routine"."owner_id" DESC, u."name", u."id"`,

    /** Keeps up to when they have seen it. Returns whether they can see it. */
    read: async (id: string, userId: string, through: string) => {
      const count = await tx.$executeRaw`
        INSERT INTO "routine_read" ("workspace_id", "routine_id", "user_id", "read_at")
        SELECT "workspace_id", "id", ${userId}::uuid, ${through}::timestamptz FROM "routine"
        WHERE ${isRoutine(id)} AND ${LIVE}
        ON CONFLICT ("workspace_id", "routine_id", "user_id")
        DO UPDATE SET "read_at" = greatest("routine_read"."read_at", excluded."read_at")`;
      return count === 1;
    },

    /**
     * When the clock last began a run, and the last time that came at all. One that brought no run holds
     * back no other.
     */
    lastTimes: async (routineId: string) => {
      const last = async (where: Prisma.RoutineRunWhereInput) => {
        const run = await tx.routineRun.findFirst({
          where: { workspaceId, routineId, startedBy: "time", ...where },
          select: { dueAt: true },
          orderBy: { dueAt: "desc" },
        });
        return run?.dueAt ?? null;
      };
      return { ran: await last({ conversationId: { not: null } }), came: await last({}) };
    },

    /**
     * Its runs that are not over: they work, or they wait for a person, a budget or a computer. It also
     * knows how a task stands that whoever acts cannot open. Make sure first that they see the routine.
     * One that an event or something new started stands aside, and no other run waits for it or ends it.
     */
    open: (routineId: string) =>
      tx.$queryRaw<
        Array<{ id: string; conversationId: string; isWorking: boolean; isAside: boolean }>
      >`
        SELECT o.*, s."started_by" IN ('event', 'change') AS "isAside" FROM routine_open(${routineId}::uuid) o
        JOIN "routine_run" s ON s."workspace_id" = ${workspaceId}::uuid AND s."id" = o."id"`,
  };
}
