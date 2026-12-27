import { Prisma } from "@company/db";
import type { Transaction } from "@company/db";

/** Where an entry of the inbox belongs. `agentId` is null for Ask. */
export interface InboxThread {
  id: string;
  agentId: string | null;
  name: string;
}
interface Named {
  id: string;
  name: string;
  face: string;
}
export type NewsRow = { thread: InboxThread; at: Date } & (
  | { kind: "flagged"; agent: Named; line: string; reason: null }
  /** `agent` is null for Ask. */
  | { kind: "paused"; agent: Named | null; line: null; reason: string }
);

/** The thread `c` by its title, or by how its first message begins. */
const THREAD = Prisma.sql`
  json_build_object('id', c."id", 'agentId', c."agent_id", 'name', coalesce(c."title", (
    SELECT left(e."content"->>'text', 200) FROM "event" e
    WHERE e."workspace_id" = c."workspace_id" AND e."conversation_id" = c."id" AND e."position" = 1
  )))`;

const IS_SNOOZED = Prisma.sql`coalesce(c."snoozed_until" > clock_timestamp(), false)`;

/** Those of the threads in `found` that this person owns, looked up all at once. */
const ownedOf = (userId: string) => Prisma.sql`
  SELECT o."conversation_id" FROM owners_of(ARRAY(SELECT DISTINCT found."id" FROM found)) o
  WHERE o."user_id" = ${userId}::uuid`;

/** Whether the thread `c` works for another one, whose owners then get what it needs. */
const IS_TASK = Prisma.sql`EXISTS (
  SELECT 1 FROM "task" own
  WHERE own."workspace_id" = c."workspace_id" AND own."conversation_id" = c."id" AND own."ended_at" IS NULL)`;

/**
 * What waits for a person and what is new for them. Nothing here is a record of its own except when
 * they last had a thread open. Row-level security leaves out what they cannot open.
 */
export function inboxRecords(tx: Transaction, workspaceId: string) {
  /** Where the work began, or the thread of the agent for someone who cannot open that one. */
  const placed = Prisma.sql`
    "request" q JOIN LATERAL (
      SELECT c.*, shown."is_origin" FROM "request_thread" shown
      JOIN "conversation" c ON c."workspace_id" = shown."workspace_id" AND c."id" = shown."conversation_id"
      WHERE shown."workspace_id" = q."workspace_id" AND shown."request_id" = q."id"
      ORDER BY shown."is_origin" DESC, shown."conversation_id" = q."conversation_id" DESC LIMIT 1
    ) c ON true`;

  return {
    /** The open cards for this person, in no order. */
    waiting: (userId: string) => tx.$queryRaw<Array<{ id: string; thread: InboxThread }>>`
      WITH found AS MATERIALIZED (
        SELECT q."id" AS "request_id", q."asked_id", c."is_origin", c."id" FROM ${placed}
        WHERE q."workspace_id" = ${workspaceId}::uuid AND q."state" = 'open' AND NOT ${IS_SNOOZED}
      ), owned AS MATERIALIZED (${ownedOf(userId)})
      SELECT found."request_id" AS "id", ${THREAD} AS "thread" FROM found
      JOIN "conversation" c ON c."workspace_id" = ${workspaceId}::uuid AND c."id" = found."id"
      WHERE found."asked_id" = ${userId}::uuid
        OR (found."is_origin" AND found."id" IN (SELECT "conversation_id" FROM owned))`,

    threadOf: async (requestId: string) => {
      const rows = await tx.$queryRaw<Array<{ thread: InboxThread }>>`
        SELECT ${THREAD} AS "thread" FROM ${placed}
        WHERE q."workspace_id" = ${workspaceId}::uuid AND q."id" = ${requestId}::uuid`;
      return rows[0]?.thread;
    },

    /**
     * What happened in the threads of this person since they last had each open, the newest first,
     * for the newest `limit` threads. Whoever settles a thread is done with its news, for everyone.
     * An agent that flags a result and settles its own thread is not.
     */
    news: (userId: string, limit: number) => tx.$queryRaw<Array<NewsRow>>`
      WITH happened AS (
        (
          SELECT DISTINCT ON (e."conversation_id", e."run_id") e."conversation_id", 'flagged' AS "kind",
            NULL::uuid AS "agent_id", e."content"->'output'->>'line' AS "line", NULL AS "reason",
            e."created_at" AS "at"
          FROM "event" e
          WHERE e."workspace_id" = ${workspaceId}::uuid AND e."kind" = 'result'
            AND e."content"->>'tool' = 'flag_result' AND e."content"->'output'->>'line' IS NOT NULL
          ORDER BY e."conversation_id", e."run_id", e."position" DESC
        )
        UNION ALL
        SELECT r."conversation_id", 'paused', NULL, NULL, r."reason", NULL FROM "run" r
        WHERE r."workspace_id" = ${workspaceId}::uuid AND r."status" = 'paused'
        UNION ALL
        SELECT t."caller_conversation_id", 'paused', coalesce(t."waiting_agent_id", t."agent_id"), NULL,
          t."waiting_for", NULL
        FROM "task" t
        WHERE t."workspace_id" = ${workspaceId}::uuid AND t."state" = 'waiting' AND t."reported_at" IS NULL
          AND t."waiting_for" <> 'request'
      ), found AS MATERIALIZED (
        SELECT c."id", h."kind", coalesce(h."agent_id", c."agent_id") AS "agent_id", h."line", h."reason", since."at"
        FROM happened h
        JOIN "conversation" c ON c."workspace_id" = ${workspaceId}::uuid AND c."id" = h."conversation_id"
        -- Work that waits is news again when a snooze ends.
        CROSS JOIN LATERAL (SELECT coalesce(h."at", greatest(c."active_at", c."snoozed_until")) AS "at") since
        -- By key for each, because a join compared every thread with every other one.
        WHERE NOT coalesce(since."at" <= (
            SELECT seen."read_at" FROM "thread_read" seen
            WHERE seen."workspace_id" = c."workspace_id" AND seen."conversation_id" = c."id"
              AND seen."user_id" = ${userId}::uuid
          ), false) AND NOT ${IS_SNOOZED}
          AND NOT (c."put_aside_at" IS NOT NULL AND c."snoozed_until" IS NULL
            AND c."put_aside_at" >= since."at" AND c."put_aside_by" IS DISTINCT FROM c."agent_id")
          AND NOT (h."kind" = 'paused' AND ${IS_TASK})
      ), owned AS MATERIALIZED (${ownedOf(userId)}), news AS MATERIALIZED (
        SELECT * FROM found WHERE "id" IN (SELECT "conversation_id" FROM owned)
      ), newest AS (
        SELECT "id", max("at") AS "at" FROM news GROUP BY "id" ORDER BY "at" DESC, "id" DESC LIMIT ${limit}
      )
      SELECT ${THREAD} AS "thread", n."kind", n."line", n."reason", n."at",
        CASE WHEN a."id" IS NOT NULL THEN json_build_object('id', a."id", 'name', a."name", 'face', a."face") END AS "agent"
      FROM newest
      JOIN news n ON n."id" = newest."id"
      JOIN "conversation" c ON c."workspace_id" = ${workspaceId}::uuid AND c."id" = n."id"
      LEFT JOIN "actor" a ON a."workspace_id" = c."workspace_id" AND a."id" = n."agent_id"
      ORDER BY newest."at" DESC, newest."id" DESC, n."at" DESC, a."id"`,

    /** Returns whether they can open the thread. */
    read: async (conversationId: string, userId: string) => {
      const count = await tx.$executeRaw`
        INSERT INTO "thread_read" ("workspace_id", "conversation_id", "user_id", "read_at")
        SELECT c."workspace_id", c."id", ${userId}::uuid, clock_timestamp() FROM "conversation" c
        WHERE c."workspace_id" = ${workspaceId}::uuid AND c."id" = ${conversationId}::uuid
        ON CONFLICT ("workspace_id", "conversation_id", "user_id") DO UPDATE SET "read_at" = excluded."read_at"`;
      return count === 1;
    },
  };
}
