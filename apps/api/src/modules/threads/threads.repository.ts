import { Prisma } from "@company/db";
import type { Transaction } from "@company/db";
import { THREAD_NAME_LENGTH } from "@company/shared";
import type { AboutSales, WorkThread } from "@company/shared";
import { unlessModelRemoved } from "../models/models.repository.ts";
import { modelColumns, threadModel } from "../models/picked-model.rules.ts";
import type { ThreadModel } from "../models/picked-model.rules.ts";
import type { Place, WorkOn } from "./threads.rules.ts";

/** How the first event `e` of a thread begins, or the name of its first file when it has no words. */
export const FIRST_WORDS = Prisma.sql`left(coalesce(
  nullif(e."content"->>'text', ''), e."content"->'files'->0->>'name'), ${THREAD_NAME_LENGTH})`;

/** The column of a thread that names what it is the work on. */
export function workColumn(on: WorkOn) {
  switch (on.kind) {
    case "issue":
      return { issueNumber: on.number };
    case "company":
      return { companyId: on.id };
    case "deal":
      return { dealId: on.id };
  }
}

/** The company or deal that `thread` is the work on, unless that is in Trash. */
export const salesOf = (thread: "c" | "t") => {
  const [workspace, company, deal] = ["workspace_id", "company_id", "deal_id"].map((column) =>
    Prisma.raw(`${thread}."${column}"`),
  );
  return Prisma.sql`(
    SELECT json_build_object('kind', 'company', 'id', it."id", 'name', it."name") FROM "company" it
    WHERE it."workspace_id" = ${workspace} AND it."id" = ${company} AND it."trashed_at" IS NULL
    UNION ALL SELECT json_build_object('kind', 'deal', 'id', it."id", 'name', it."name") FROM "deal" it
    WHERE it."workspace_id" = ${workspace} AND it."id" = ${deal} AND it."trashed_at" IS NULL
  )`;
};

interface Person {
  userId: string;
  name: string;
}

/** A thread and where it stands right now. */
export type ThreadRow = {
  id: string;
  title: string | null;
  question: string;
  agent: { id: string; name: string; face: string };
  model: string | null;
  device: string | null;
  shared: boolean;
  starter: string;
  isYours: boolean;
  owners: Array<Person>;
  status: Prisma.RunModel["status"];
  at: Date;
  settlesAt: Date;
  waitsForDevice: boolean;
  isWaiting: boolean;
  issueNumber: number | null;
  sales: AboutSales | null;
  routine: { id: string; name: string } | null;
  returns: Array<{ id: string; name: string; nextAt: string | null }>;
  revision: number;
} & (
  | { place: "active" }
  | { place: "snoozed"; by: string; snoozedUntil: Date }
  /** `by` is null when it settled because it was quiet. */
  | { place: "settled"; by: string | null }
);

/** Whether the run `r` goes on once the device of its thread reports. Every other queued one has a job. */
export const WAITS_FOR_DEVICE = Prisma.sql`(r."status" = 'queued' AND r."job_id" IS NULL)`;

/** Not that of the transaction, which may have waited long for the lock. Cut like the columns. */
const NOW = Prisma.sql`date_trunc('milliseconds', clock_timestamp())`;

/** One moment for a whole query, so that a snooze that ends meanwhile is over everywhere or nowhere. */
const READ_AT = Prisma.sql`statement_timestamp()`;

/** Since when the thread `c` is quiet. The end of a snooze counts like something that happened. */
const quietSince = (now: Prisma.Sql) => Prisma.sql`
  greatest(c."active_at", CASE WHEN c."snoozed_until" <= ${now} THEN c."snoozed_until" END)`;

/** From when on the thread `c` is settled: since someone settled it, or after seven quiet days. */
const settlesAt = (now: Prisma.Sql) => Prisma.sql`
  CASE WHEN c."put_aside_at" IS NOT NULL AND c."snoozed_until" IS NULL THEN c."put_aside_at"
    ELSE ${quietSince(now)} + interval '7 days' END`;
export const SETTLES_AT = settlesAt(READ_AT);
/** For a change, which may have waited for the thread since it began. */
const SETTLES_NOW = settlesAt(NOW);

/**
 * What works or waits in each thread `c`. That keeps it active, except work of a routine alone, which
 * stays unseen until its agent has something to say.
 */
const HELD = Prisma.sql`
  LEFT JOIN (
    SELECT "thread", bool_or("kind" = 'card') AS "isWaiting", bool_or("kind" <> 'card') AS "isWorking",
      bool_or(NOT "is_routine") AS "isActive"
    FROM thread_holds() GROUP BY "thread"
  ) held ON held."thread" = c."id"`;

/**
 * Where the thread `c` stands, which is worked out here and nowhere else. An agent can settle its
 * own thread, which counts once nothing holds it any more.
 */
const PLACE = Prisma.sql`
  CASE
    WHEN c."snoozed_until" > ${READ_AT} THEN 'snoozed'
    WHEN ${SETTLES_AT} <= ${READ_AT} AND held."isActive" IS NOT TRUE THEN 'settled'
    ELSE 'active'
  END`;

/**
 * What happened last in each thread `c`. What an agent learned or that it waits for a device moves no
 * thread up, because nobody wrote. The limit makes the database look it up by key for each thread. As a
 * join, it compared every thread with every event when it last counted few of them.
 */
const LAST = Prisma.sql`
  JOIN LATERAL (
    SELECT e."run_id", e."created_at" FROM "event" e
    WHERE e."workspace_id" = c."workspace_id" AND e."conversation_id" = c."id"
      AND e."kind" NOT IN ('learned', 'undone', 'waited')
    ORDER BY e."position" DESC LIMIT 1
  ) last ON true`;
const AT = Prisma.sql`greatest(last."created_at", ${quietSince(READ_AT)})`;

/**
 * The threads that match, each with its place. One also waits for its device while every task under way
 * does. The run has a limit for the same reason as `LAST`.
 */
export const threadsWhere = (which: Prisma.Sql) => Prisma.sql`
  SELECT c."workspace_id", c."id", c."agent_id", c."issue_number", c."company_id", c."deal_id", c."title", c."model", c."device_id", c."private_to" IS NULL AS "shared", c."started_by",
    c."put_aside_by", c."snoozed_until" AS "snoozedUntil", c."revision",
    coalesce(held."isWaiting", false) AS "isWaiting",
    ${WAITS_FOR_DEVICE} OR (r."status" = 'complete' AND c."device_id" IS NOT NULL AND coalesce(tasks."areAway", false)) AS "waitsForDevice",
    CASE WHEN r."status" <> 'complete' OR NOT tasks."areOpen" THEN r."status"::text
      WHEN held."isWorking" THEN 'running' ELSE 'paused' END AS "status",
    ${AT} AS "at", ${SETTLES_AT} AS "settlesAt", ${PLACE} AS "place"
  FROM "conversation" c
  ${LAST}
  JOIN LATERAL (
    SELECT * FROM "run"
    WHERE "workspace_id" = c."workspace_id" AND "conversation_id" = c."id" AND "id" = last."run_id" LIMIT 1
  ) r ON true
  CROSS JOIN LATERAL (
    SELECT count(*) > 0 AS "areOpen", bool_and(EXISTS (
      SELECT 1 FROM "run" r WHERE r."workspace_id" = t."workspace_id" AND r."conversation_id" = t."conversation_id"
        AND ${WAITS_FOR_DEVICE}
    )) FILTER (WHERE t."state" = 'working') AS "areAway"
    FROM "task" t WHERE t."workspace_id" = c."workspace_id" AND t."caller_conversation_id" = c."id"
      AND t."reported_at" IS NULL
  ) tasks
  ${HELD}
  WHERE ${which}`;

/**
 * Where the threads stand that whoever acts can see, and who owns them, inside one transaction.
 * Row-level security leaves out all others.
 */
export function threadRecords(tx: Transaction, workspaceId: string) {
  const isThread = (conversationId: string) =>
    Prisma.sql`c."workspace_id" = ${workspaceId}::uuid AND c."id" = ${conversationId}::uuid`;
  /**
   * Threads of tasks stand beside the one that handed them over, and in no list. Runs of routines that
   * had nothing to say are only in the history of their routine.
   */
  const isListed = (agentId: string | null) =>
    Prisma.sql`c."workspace_id" = ${workspaceId}::uuid
      AND ${agentId ? Prisma.sql`c."agent_id" = ${agentId}::uuid` : Prisma.sql`true`}
      AND NOT c."is_quiet" AND NOT EXISTS (SELECT 1 FROM "task" t WHERE t."workspace_id" = c."workspace_id" AND t."conversation_id" = c."id")`;

  /** Adds the names, only for the threads that are left, and looks up all their owners at once. */
  const described = (userId: string, threads: Prisma.Sql) => Prisma.sql`
    WITH t AS MATERIALIZED (${threads}), owned AS MATERIALIZED (
      SELECT o."conversation_id",
        json_agg(json_build_object('userId', u."id", 'name', u."name") ORDER BY u."name", u."id") AS "owners"
      FROM owners_of(ARRAY(SELECT "id" FROM t)) o JOIN "user" u ON u."id" = o."user_id"
      GROUP BY o."conversation_id"
    )
    SELECT t."id", t."title", t."model", d."name" AS "device", t."shared", t."status", t."at", t."place", t."snoozedUntil",
      t."settlesAt", t."isWaiting", t."waitsForDevice", t."revision", i."number" AS "issueNumber",
      ${salesOf("t")} AS "sales", (
        SELECT json_build_object('id', o."id", 'name', o."name") FROM "routine_run" s
        JOIN "routine" o ON o."workspace_id" = s."workspace_id" AND o."id" = s."routine_id"
          AND o."trashed_at" IS NULL
        JOIN "event" e ON e."workspace_id" = s."workspace_id" AND e."conversation_id" = s."conversation_id"
          AND e."position" = 1 AND e."run_id" = s."id"
        WHERE s."workspace_id" = ${workspaceId}::uuid AND s."conversation_id" = t."id"
      ) AS "routine", (
        SELECT coalesce(json_agg(json_build_object('id', o."id", 'name', o."name",
          'nextAt', to_char(o."next_at" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
        ) ORDER BY o."next_at", o."id"), '[]') FROM "routine" o
        WHERE o."workspace_id" = ${workspaceId}::uuid AND o."answers_in" = t."id" AND o."state" = 'on'
      ) AS "returns", (
        SELECT ${FIRST_WORDS} FROM "event" e
        WHERE e."workspace_id" = ${workspaceId}::uuid AND e."conversation_id" = t."id" AND e."position" = 1
      ) AS "question",
      json_build_object('id', a."id", 'name', a."name", 'face', a."face") AS "agent",
      coalesce(starter."name", s."name", '') AS "starter", t."started_by" = ${userId}::uuid AS "isYours",
      CASE WHEN t."place" = 'snoozed' OR t."snoozedUntil" IS NULL THEN coalesce(putter."name", p."name") END AS "by",
      owned."owners"
    FROM t
    JOIN owned ON owned."conversation_id" = t."id"
    LEFT JOIN "device" d ON d."workspace_id" = ${workspaceId}::uuid AND d."id" = t."device_id"
    JOIN "actor" a ON a."workspace_id" = ${workspaceId}::uuid AND a."id" = t."agent_id"
    JOIN "actor" s ON s."workspace_id" = ${workspaceId}::uuid AND s."id" = t."started_by"
    LEFT JOIN "user" starter ON starter."id" = s."user_id"
    LEFT JOIN "issue" i ON i."workspace_id" = ${workspaceId}::uuid AND i."number" = t."issue_number"
      AND i."trashed_at" IS NULL
    LEFT JOIN "actor" p ON p."workspace_id" = ${workspaceId}::uuid AND p."id" = t."put_aside_by"
    LEFT JOIN "user" putter ON putter."id" = p."user_id"
    ORDER BY t."at" DESC, t."id" DESC`;

  /**
   * The next Only me thread of this person with the agent starts with this model. Not while they only
   * ever took that of the agent, so that they still get another one when the agent does.
   */
  const rememberChoice = (conversationId: string) =>
    tx.$executeRaw`
      UPDATE "conversation" c SET "picked_at" = clock_timestamp()
      FROM "agent" a
      LEFT JOIN "agent_share" s
        ON s."workspace_id" = a."workspace_id" AND s."agent_id" = a."id" AND s."user_id" = scope_user()
      JOIN "agent_version" v ON v."workspace_id" = a."workspace_id" AND v."agent_id" = a."id"
        AND v."number" = coalesce(s."version", a."version")
      WHERE c."workspace_id" = ${workspaceId}::uuid AND c."id" = ${conversationId}::uuid
        AND a."workspace_id" = c."workspace_id" AND a."id" = c."agent_id"
        AND c."private_to" IS NOT NULL AND (
          (c."connection_id", c."model") IS DISTINCT FROM (v."connection_id", v."model")
          OR EXISTS (SELECT 1 FROM "conversation" earlier WHERE earlier."workspace_id" = c."workspace_id"
            AND earlier."private_to" = c."private_to" AND earlier."agent_id" = c."agent_id"
            AND earlier."picked_at" IS NOT NULL)
        )`;

  return {
    /** Comes last, after every other lock. Whoever wakes the thread meanwhile waits for its turn. */
    lock: async (conversationId: string) => {
      await tx.$queryRaw`SELECT 1 FROM "conversation" c WHERE ${isThread(conversationId)} FOR NO KEY UPDATE`;
    },

    /**
     * Those with one agent, or with all. The latest activity first, and only what comes after `after`.
     * Where each thread stands takes a look at all of them, so the same look counts them. The rest
     * is looked up only for those of the place, or of the page.
     */
    list: async (
      userId: string,
      { agentId, place }: { agentId: string | null; place: Place },
      after: { at: string; id: string } | null,
      limit: number,
    ) => {
      // An empty page is one row with the counts and no thread.
      const rows = await tx.$queryRaw<
        Array<{ counts: Record<Place, number> } & (ThreadRow | { id: null })>
      >`
        WITH placed AS MATERIALIZED (
          SELECT c.*, ${PLACE} AS "place" FROM "conversation" c ${HELD} WHERE ${isListed(agentId)}
        ), chosen AS MATERIALIZED (
          SELECT c."id", ${AT} AS "at" FROM placed c ${LAST}
          WHERE c."place" = ${place}
            AND ${after ? Prisma.sql`(${AT}, c."id") < (${after.at}::timestamptz, ${after.id}::uuid)` : Prisma.sql`true`}
          ORDER BY 2 DESC, 1 DESC LIMIT ${limit}
        ), page AS (${described(
          userId,
          threadsWhere(
            Prisma.sql`c."workspace_id" = ${workspaceId}::uuid AND c."id" IN (SELECT "id" FROM chosen)`,
          ),
        )})
        SELECT page.*, (
          SELECT json_build_object(
            'active', count(*) FILTER (WHERE "place" = 'active'),
            'snoozed', count(*) FILTER (WHERE "place" = 'snoozed'),
            'settled', count(*) FILTER (WHERE "place" = 'settled')
          ) FROM placed
        ) AS "counts"
        FROM (SELECT 1) one LEFT JOIN page ON true
        ORDER BY page."at" DESC, page."id" DESC`;
      return {
        threads: rows.filter((row) => row.id !== null),
        counts: rows[0]?.counts ?? { active: 0, snoozed: 0, settled: 0 },
      };
    },

    find: async (userId: string, conversationId: string) => {
      const threads = described(userId, threadsWhere(isThread(conversationId)));
      return (await tx.$queryRaw<Array<ThreadRow>>`${threads}`).at(0);
    },

    /** The threads of these agents on it, in the order in which they are locked. */
    workBy: (agentIds: Array<string>, on: WorkOn) =>
      tx.conversation.findMany({
        where: { workspaceId, ...workColumn(on), agentId: { in: agentIds } },
        select: { id: true, agentId: true },
        orderBy: { id: "asc" },
      }),

    /** The work on it as its screen shows it. The latest activity first. */
    workOn: async (on: WorkOn): Promise<Array<WorkThread>> => {
      const which =
        on.kind === "issue"
          ? Prisma.sql`c."issue_number" = ${on.number}`
          : Prisma.sql`${Prisma.raw(`c."${on.kind}_id"`)} = ${on.id}::uuid`;
      const rows = await tx.$queryRaw<Array<Omit<WorkThread, "at"> & { at: Date }>>`
      SELECT t."id", t."status", t."waitsForDevice", t."isWaiting", t."at",
        json_build_object('id', a."id", 'name', a."name", 'face', a."face") AS "agent"
      FROM (${threadsWhere(Prisma.sql`c."workspace_id" = ${workspaceId}::uuid AND ${which}`)}) t
      JOIN "actor" a ON a."workspace_id" = ${workspaceId}::uuid AND a."id" = t."agent_id"
      ORDER BY t."at" DESC, t."id" DESC`;
      return rows.map(({ at, ...thread }) => ({ ...thread, at: at.toISOString() }));
    },

    /** What keeps the thread from being settled now, here and in the tasks at any depth below. */
    holds: (conversationId: string) => tx.$queryRaw<
      Array<{ kind: "run" | "task" | "card"; agentId: string }>
    >`
      SELECT "kind", "agent" AS "agentId" FROM thread_holds() WHERE "thread" = ${conversationId}::uuid`,

    /**
     * Something wakes the thread and every one it works for: a person wrote, decided or woke it, its
     * work waits for one, or a routine has something to say there. Whatever put them aside is over, so
     * an old snooze can never come back.
     * Nothing that others wait for may be locked after this.
     */
    wake: async (conversationId: string) => {
      await tx.$executeRaw`
        UPDATE "conversation" c
        SET "news_until" = news_done(c), "active_at" = ${NOW}, "put_aside_at" = NULL, "put_aside_by" = NULL,
          "snoozed_until" = NULL, "is_quiet" = false,
          "revision" = "revision" + 1
        WHERE ${isThread(conversationId)}`;
      await tx.$executeRaw`SELECT wake_above(${conversationId}::uuid)`;
    },

    /**
     * Another agent wrote something. The quiet time begins, but only a person or what waits for one
     * brings back a thread that was put aside.
     */
    stir: async (conversationId: string) => {
      await tx.$executeRaw`
        UPDATE "conversation" c SET "active_at" = ${NOW}, "revision" = "revision" + 1
        WHERE ${isThread(conversationId)} AND ${SETTLES_NOW} > ${NOW}`;
    },

    /**
     * Work ended, which begins the quiet time, and whoever has not seen that sees an older thread.
     * Not when it began in a thread that was settled.
     */
    rest: async (conversationId: string, runId: string) => {
      await tx.$executeRaw`
        UPDATE "conversation" c SET "active_at" = ${NOW}, "revision" = "revision" + 1
        FROM "run" r
        WHERE ${isThread(conversationId)} AND r."workspace_id" = c."workspace_id" AND r."id" = ${runId}::uuid
          AND NOT (${SETTLES_NOW} <= ${NOW} AND r."created_at" >= ${SETTLES_NOW})`;
    },

    /** Takes back a Settle that waited for the end of work which someone stops. */
    unsettle: async (conversationId: string) => {
      await tx.$executeRaw`
        UPDATE "conversation" c SET "put_aside_at" = NULL, "put_aside_by" = NULL
        WHERE ${isThread(conversationId)} AND c."snoozed_until" IS NULL`;
    },

    /** Snoozes the thread until then, or settles it. A snooze that is over still counts as activity. */
    putAside: async (conversationId: string, by: string, snoozedUntil: Date | null) => {
      await tx.$executeRaw`
        UPDATE "conversation" c
        SET "news_until" = news_done(c), "active_at" = ${quietSince(NOW)}, "put_aside_at" = ${NOW}, "put_aside_by" = ${by}::uuid,
          "snoozed_until" = ${snoozedUntil?.toISOString() ?? null}::timestamptz, "revision" = "revision" + 1
        WHERE ${isThread(conversationId)}`;
    },

    /** Leaves the quiet time and the news as they were before, unlike `wake`. */
    takeBack: async (conversationId: string) => {
      await tx.$executeRaw`
        UPDATE "conversation" c
        SET "put_aside_at" = NULL, "put_aside_by" = NULL, "snoozed_until" = NULL, "revision" = "revision" + 1
        WHERE ${isThread(conversationId)}`;
    },

    rename: (conversationId: string, title: string | null) =>
      tx.conversation.updateMany({ where: { workspaceId, id: conversationId }, data: { title } }),

    /** Everyone who can use this public agent, and so open its shared threads. */
    people: (agentId: string) => tx.$queryRaw<Array<Person>>`
      SELECT u."id" AS "userId", u."name" FROM "user" u
      WHERE u."id" IN (SELECT agent_people(${agentId}::uuid)) ORDER BY u."name", u."id"`,

    /** Those who count as its owners now, also when everyone in `thread_owner` has left. */
    owners: async (conversationId: string) => {
      const rows = await tx.$queryRaw<
        Array<{ userId: string }>
      >`SELECT "user_id" AS "userId" FROM owners_of(ARRAY[${conversationId}::uuid]) ORDER BY 1`;
      return rows.map(({ userId }) => userId);
    },

    /** Returns whether that made someone an owner. An agent can still work for someone who left. */
    addOwner: async (conversationId: string, userId: string) => {
      const count = await tx.$executeRaw`
        INSERT INTO "thread_owner" ("workspace_id", "conversation_id", "user_id")
        SELECT "workspace_id", ${conversationId}::uuid, "user_id" FROM "membership"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "user_id" = ${userId}::uuid
        ON CONFLICT DO NOTHING`;
      return count === 1;
    },

    /** Returns whether they were one. */
    removeOwner: async (conversationId: string, userId: string) => {
      const { count } = await tx.threadOwner.deleteMany({
        where: { workspaceId, conversationId, userId },
      });
      return count === 1;
    },

    rememberChoice,

    /**
     * A new thread, which needs `start`, because every thread has a run. Returns false when the ID is
     * taken, also by a thread that whoever acts cannot see.
     */
    open: async (thread: Omit<Prisma.ConversationCreateManyInput, "workspaceId">) => {
      const { count } = await tx.conversation.createMany({
        data: { workspaceId, ...thread },
        skipDuplicates: true,
      });
      return count === 1;
    },

    /**
     * `model` is null once it was removed, and `privateTo` for a shared thread. Only its person sees the
     * name of `device`, and none of their agents does.
     */
    thread: async (conversationId: string) => {
      const [found] = await tx.$queryRaw<
        Array<{
          connectionId: string | null;
          deviceId: string | null;
          harness: string | null;
          model: string | null;
          /** The name of the device. */
          device: string | null;
          privateTo: string | null;
          /** The issue that the thread is the work on, unless that is in Trash. */
          issueNumber: number | null;
          /** The same for a company or a deal. */
          sales: AboutSales | null;
          agent: { id: string; name: string; face: string; kind: "private" | "public" };
        }>
      >`
        SELECT c."connection_id" AS "connectionId", c."device_id" AS "deviceId", c."harness", c."model",
          d."name" AS "device", c."private_to" AS "privateTo", i."number" AS "issueNumber",
          ${salesOf("c")} AS "sales",
          json_build_object('id', a."id", 'name', a."name", 'face', a."face", 'kind', c."agent_kind") AS "agent"
        FROM "conversation" c
        JOIN "actor" a ON a."workspace_id" = c."workspace_id" AND a."id" = c."agent_id"
        LEFT JOIN "device" d ON d."workspace_id" = c."workspace_id" AND d."id" = c."device_id"
        LEFT JOIN "issue" i ON i."workspace_id" = c."workspace_id" AND i."number" = c."issue_number"
          AND i."trashed_at" IS NULL
        WHERE c."workspace_id" = ${workspaceId}::uuid AND c."id" = ${conversationId}::uuid`;
      if (!found) {
        return null;
      }
      const { device, privateTo, issueNumber, sales, agent } = found;
      const shared = privateTo === null;
      return { model: threadModel(found), device, shared, privateTo, issueNumber, sales, agent };
    },

    /** Needs `hold`, and a thread that may get another model. Returns false when this one is gone too. */
    pickModel: async (conversationId: string, picked: ThreadModel) => {
      const changed = await unlessModelRemoved(
        tx.conversation.updateMany({
          where: { workspaceId, id: conversationId },
          data: modelColumns(picked),
        }),
      );
      if (changed) {
        await rememberChoice(conversationId);
      }
      return changed !== null;
    },

    /** Null when this person never chose another model than that of the agent, or it was removed. */
    lastPicked: async (agentId: string, userId: string) => {
      const last = await tx.conversation.findFirst({
        where: {
          workspaceId,
          agentId,
          privateTo: userId,
          pickedAt: { not: null },
          model: { not: null },
        },
        select: { connectionId: true, deviceId: true, harness: true, model: true },
        orderBy: { pickedAt: "desc" },
      });
      return last && threadModel(last);
    },
  };
}
