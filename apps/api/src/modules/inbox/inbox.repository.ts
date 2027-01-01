import { Prisma } from "@company/db";
import type { Transaction } from "@company/db";
import { described } from "../routines/routines.repository.ts";
import { FIRST_WORDS } from "../threads/threads.repository.ts";

/** Where an entry of the inbox belongs. */
interface InboxThread {
  id: string;
  agentId: string;
  name: string;
}
interface Named {
  id: string;
  name: string;
  face: string;
}
/** Where a card belongs. `isOrigin` is false for someone who cannot open where the work began. */
interface Placed {
  thread: InboxThread;
  isOrigin: boolean;
  /** The start of a routine to which the step there belongs. */
  routineRun: { id: string; routineId: string } | null;
}
export type NewsRow = { thread: InboxThread; at: Date } & (
  | { kind: "flagged"; agent: Named; line: string; reason: null }
  | { kind: "paused"; agent: Named; line: null; reason: string }
);
type EntryRow = ({ kind: "request"; requestId: string } & Placed) | NewsRow;

/** The thread `c` by its title, or by how its first message begins. */
const THREAD = Prisma.sql`
  json_build_object('id', c."id", 'agentId', c."agent_id", 'name', coalesce(c."title", (
    SELECT ${FIRST_WORDS} FROM "event" e
    WHERE e."workspace_id" = c."workspace_id" AND e."conversation_id" = c."id" AND e."position" = 1
  )))`;

/**
 * What waits for a person and what is new for them. Nothing here is a record of its own except up
 * to when they have seen a thread. Row-level security leaves out what they cannot open.
 */
export function inboxRecords(tx: Transaction, workspaceId: string) {
  /** The thread `c` that shows the card `q`: where the work began, or else the one of the agent. */
  const PLACE = Prisma.sql`
    JOIN LATERAL (
      SELECT c.*, shown."is_origin", shown."step" FROM "request_thread" shown
      JOIN "conversation" c ON c."workspace_id" = shown."workspace_id" AND c."id" = shown."conversation_id"
      WHERE shown."workspace_id" = q."workspace_id" AND shown."request_id" = q."id"
      ORDER BY shown."is_origin" DESC, shown."conversation_id" = q."conversation_id" DESC LIMIT 1
    ) c ON true`;
  const ROUTINE_RUN = Prisma.sql`(
    SELECT json_build_object('id', s."id", 'routineId', s."routine_id") FROM "event" e
    JOIN "run" r ON r."workspace_id" = e."workspace_id" AND r."id" = e."run_id"
    JOIN "routine_run" s ON s."workspace_id" = r."workspace_id" AND s."id" = r."routine_run_id"
    WHERE e."workspace_id" = c."workspace_id" AND e."conversation_id" = c."id" AND e."position" = c."step"
  )`;

  /**
   * The runs of the routine of `s` that are for a later time and began before `w` paused. No later run
   * makes up for one that an event or something new started, so for that they count whenever they began.
   */
  const NEWER = described(Prisma.sql`
    SELECT later.* FROM "routine_run" later
    WHERE later."workspace_id" = s."workspace_id" AND later."routine_id" = s."routine_id"
      AND (later."due_at" > s."due_at" OR (later."due_at" = s."due_at" AND later."id" < s."id"))
      AND (later."created_at" < w."since" OR s."started_by" IN ('event', 'change'))`);

  return {
    /**
     * The open cards, and what happened in each thread since this person saw it, for the `limit`
     * threads with the newest news. The newest first. All of it belongs to the owners of the thread
     * where the work began, and a card also to whom it names. While that thread is snoozed, nobody
     * has it.
     */
    entries: async (userId: string, limit: number) => tx.$queryRaw<Array<EntryRow>>`
      WITH waits AS MATERIALIZED (
        SELECT * FROM waits_for_person() w WHERE NOT coalesce(w."snoozed_until" > clock_timestamp(), false)
      ), happened AS (
        (
          SELECT DISTINCT ON (e."conversation_id", e."run_id") e."conversation_id" AS "thread", 'flagged' AS "kind",
            NULL::uuid AS "agent", e."content"->'output'->>'line' AS "line", NULL AS "reason", e."created_at" AS "at"
          FROM "event" e
          WHERE e."workspace_id" = ${workspaceId}::uuid AND e."kind" = 'result'
            AND e."content"->>'tool' = 'flag_result' AND e."content"->'output'->>'line' IS NOT NULL
          ORDER BY e."conversation_id", e."run_id", e."position" DESC
        )
        UNION ALL
        -- Work that waits is news again when a snooze ends.
        SELECT w."thread", 'paused', w."agent", NULL, w."reason", greatest(w."since", w."snoozed_until")
        -- The trouble of a routine is one line for all its runs, which its owner gets, see troubleOf. That
        -- line ends at a newer run that did not fail, or failed before someone turned the routine on again.
        -- So a run that failed only after it is news here.
        FROM waits w WHERE w."request" IS NULL AND NOT EXISTS (
          SELECT 1 FROM "routine_run" s
          JOIN "routine" own ON own."workspace_id" = s."workspace_id" AND own."id" = s."routine_id"
          WHERE s."workspace_id" = ${workspaceId}::uuid AND s."id" = w."routine_run"
            AND own."trashed_at" IS NULL AND ${userId}::uuid IN (SELECT routine_owners(own."id"))
            AND NOT EXISTS (
              SELECT 1 FROM (${NEWER}) newer
              WHERE newer."state" NOT IN ('working', 'missed', 'skipped')
                AND (newer."state" <> 'failed' OR own."state_at" BETWEEN newer."at" AND w."since")
            )
        )
      ), seen AS MATERIALIZED (
        -- One value for all threads. Looked up in the table for each, this read all of it every time
        -- when the database had counted no rows.
        SELECT jsonb_object_agg(r."conversation_id", r."read_at") AS "until" FROM "thread_read" r
        WHERE r."workspace_id" = ${workspaceId}::uuid AND r."user_id" = ${userId}::uuid
      ), fresh AS MATERIALIZED (
        SELECT h.*, c."agent_id" FROM happened h CROSS JOIN LATERAL (
          -- Without the offset, this became a join that compared every thread with every other one.
          SELECT own."agent_id", news_done(own) AS "done" FROM "conversation" own
          WHERE own."workspace_id" = ${workspaceId}::uuid AND own."id" = h."thread"
            AND NOT coalesce(own."snoozed_until" > clock_timestamp(), false) OFFSET 0
        ) c
        WHERE h."at" > coalesce(
          greatest(c."done", ((SELECT "until" FROM seen) ->> h."thread"::text)::timestamptz), '-infinity'
        )
      ), owned AS MATERIALIZED (
        SELECT o."conversation_id" FROM owners_of(ARRAY(SELECT "thread" FROM waits UNION SELECT "thread" FROM fresh)) o
        WHERE o."user_id" = ${userId}::uuid
      ), news AS MATERIALIZED (
        -- Without IS TRUE, this became a join that compared every thread with every other one.
        SELECT * FROM fresh WHERE ("thread" IN (SELECT "conversation_id" FROM owned)) IS TRUE
      ), newest AS (
        SELECT "thread" FROM news GROUP BY "thread" ORDER BY max("at") DESC, "thread" LIMIT ${limit}
      )
      SELECT * FROM (
        SELECT 'request' AS "kind", q."id" AS "requestId", ${THREAD} AS "thread", c."is_origin" AS "isOrigin",
          ${ROUTINE_RUN} AS "routineRun", NULL AS "agent", NULL AS "line", NULL AS "reason", q."created_at" AS "at"
        FROM waits w
        JOIN "request" q ON q."workspace_id" = ${workspaceId}::uuid AND q."id" = w."request" ${PLACE}
        WHERE q."asked_id" = ${userId}::uuid OR w."thread" IN (SELECT "conversation_id" FROM owned)
        UNION ALL
        SELECT n."kind", NULL, ${THREAD}, NULL, NULL,
          json_build_object('id', a."id", 'name', a."name", 'face', a."face"),
          n."line", n."reason", n."at"
        FROM news n
        JOIN newest ON newest."thread" = n."thread"
        JOIN "conversation" c ON c."workspace_id" = ${workspaceId}::uuid AND c."id" = n."thread"
        JOIN "actor" a ON a."workspace_id" = c."workspace_id" AND a."id" = coalesce(n."agent", n."agent_id")
      ) entry ORDER BY "at" DESC, "agent"->>'id'`,

    placeOf: async (requestId: string) => {
      const rows = await tx.$queryRaw<Array<Placed>>`
        SELECT ${THREAD} AS "thread", c."is_origin" AS "isOrigin", ${ROUTINE_RUN} AS "routineRun" FROM "request" q ${PLACE}
        WHERE q."workspace_id" = ${workspaceId}::uuid AND q."id" = ${requestId}::uuid`;
      return rows[0];
    },

    /** Keeps up to when they have seen the thread. Returns whether they can open it. */
    read: async (conversationId: string, userId: string, through: string) => {
      const count = await tx.$executeRaw`
        INSERT INTO "thread_read" ("workspace_id", "conversation_id", "user_id", "read_at")
        SELECT c."workspace_id", c."id", ${userId}::uuid, ${through}::timestamptz FROM "conversation" c
        WHERE c."workspace_id" = ${workspaceId}::uuid AND c."id" = ${conversationId}::uuid
        ON CONFLICT ("workspace_id", "conversation_id", "user_id")
        DO UPDATE SET "read_at" = greatest("thread_read"."read_at", excluded."read_at")`;
      return count === 1;
    },
  };
}
