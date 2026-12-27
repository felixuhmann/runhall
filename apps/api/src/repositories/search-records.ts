import { Prisma } from "@company/db";
import type { Transaction } from "@company/db";
import type { ThreadStatus } from "../domain/lookup.ts";
import { NAME_LENGTH } from "../domain/thread.ts";
import type { Place } from "../domain/thread.ts";
import { queryOf, snippetOf } from "./snippet.ts";
import { threadsWhere } from "./thread-records.ts";

interface NamedAgent {
  id: string;
  name: string;
  face: string;
}

interface FoundThread<Agent extends NamedAgent | null> {
  id: string;
  title: string;
  agent: Agent;
  status: ThreadStatus;
  place: Place;
  at: Date;
  /** The agent whose task it is. */
  handedOverBy: string | null;
  /** Where the words stand. Null without words to look for, and when only the title has them. */
  hit: { position: number; snippet: string } | null;
}

interface WrittenWords {
  position: number;
  /** Null for the agent of the thread. */
  by: string | null;
  for: string | null;
  to: Array<string>;
  at: Date;
  text: string;
  /** Of the whole message, in characters as PostgreSQL counts them. */
  length: number;
}

const ALL = Prisma.sql`true`;

/** The generated column holds no more of each message. */
const SEARCHED_LENGTH = 100_000;

/** What an agent has to know about a thread `t` of `threadsWhere`: whose turn it is. */
const STATUS = Prisma.sql`
  CASE WHEN t."isWaiting" OR t."status" = 'paused' THEN 'waiting'
    WHEN t."status" IN ('queued', 'running') THEN 'working' ELSE 'idle' END`;

/**
 * What an agent may see of the threads that row-level security shows it, from the thread it works in.
 * Another Only me thread stays closed, also of the same person, unless it is a task from here.
 */
const isOpenFrom = (conversationId: string) => Prisma.sql`(
  c."private_to" IS NULL OR c."id" = ${conversationId}::uuid OR EXISTS (
    SELECT 1 FROM "task" own WHERE own."workspace_id" = c."workspace_id"
      AND own."conversation_id" = c."id" AND own."caller_conversation_id" = ${conversationId}::uuid
  )
)`;

/** Finds and reads threads, as far as row-level security shows them to whoever acts. */
export function searchRecords(tx: Transaction, workspaceId: string) {
  /**
   * The newest activity first. `which` chooses by the thread `c` itself, and `where` by what
   * `threadsWhere` works out for it as `t`. Words can also stand in the title that someone gave it.
   */
  const find = <Agent extends NamedAgent | null>(
    { which = ALL, where = ALL }: { which?: Prisma.Sql; where?: Prisma.Sql },
    words: string | null,
    limit: number,
  ) => {
    const query = words === null ? null : queryOf(words);
    const hasWords = query
      ? Prisma.sql`(c."id" IN (SELECT thread FROM events_with(${query}))
          OR to_tsvector('simple', c."title") || to_tsvector('english', c."title") @@ ${query})`
      : ALL;
    return tx.$queryRaw<Array<FoundThread<Agent>>>`
      WITH page AS MATERIALIZED (
        SELECT t.*, ${STATUS} AS "turn"
        FROM (${threadsWhere(Prisma.sql`c."workspace_id" = ${workspaceId}::uuid AND ${which} AND ${hasWords}`)}) t
        WHERE ${where} ORDER BY t."at" DESC, t."id" DESC LIMIT ${limit}
      )
      SELECT page."id", coalesce(page."title", CASE first."kind" WHEN 'task' THEN first."content"->>'title' END,
          left(first."words", ${NAME_LENGTH})) AS "title",
        CASE WHEN a."id" IS NOT NULL
          THEN json_build_object('id', a."id", 'name', a."name", 'face', a."face") END AS "agent",
        page."turn" AS "status", page."place", page."at",
        CASE first."kind" WHEN 'task' THEN s."name" END AS "handedOverBy",
        ${
          query
            ? Prisma.sql`(
                SELECT json_build_object('position', e."position", 'snippet',
                  ${snippetOf(Prisma.sql`left(e."words", ${SEARCHED_LENGTH}::int)`, query)})
                FROM "event" e
                WHERE e."workspace_id" = c."workspace_id" AND e."conversation_id" = c."id"
                  AND e."search" @@ ${query}
                ORDER BY ts_rank(e."search", ${query}) DESC, e."position" DESC LIMIT 1
              )`
            : Prisma.sql`NULL`
        } AS "hit"
      FROM page
      JOIN "conversation" c ON c."workspace_id" = ${workspaceId}::uuid AND c."id" = page."id"
      JOIN "event" first
        ON first."workspace_id" = c."workspace_id" AND first."conversation_id" = c."id" AND first."position" = 1
      JOIN "actor" s ON s."workspace_id" = c."workspace_id" AND s."id" = c."started_by"
      LEFT JOIN "actor" a ON a."workspace_id" = c."workspace_id" AND a."id" = c."agent_id"
      ORDER BY page."at" DESC, page."id" DESC`;
  };

  return {
    /** Every thread with these words in one message. Those with Ask have no agent. */
    threads: (words: string, limit: number) => find<NamedAgent | null>({}, words, limit),

    /**
     * What an agent finds from the thread it works in, without that thread. Those with Ask are
     * always Only me and never a task, so none of them is open from there.
     */
    threadsFrom: (
      conversationId: string,
      {
        words,
        agentId,
        status,
        place,
        before,
      }: {
        words?: string | undefined;
        agentId?: string | undefined;
        status?: ThreadStatus | undefined;
        place?: Place | undefined;
        before?: { at: string; id: string } | undefined;
      },
      limit: number,
    ) =>
      find<NamedAgent>(
        {
          which: Prisma.sql`c."id" <> ${conversationId}::uuid AND ${isOpenFrom(conversationId)}
            AND ${agentId ? Prisma.sql`c."agent_id" = ${agentId}::uuid` : ALL}`,
          where: Prisma.sql`${status ? Prisma.sql`${STATUS} = ${status}` : ALL}
            AND ${place ? Prisma.sql`t."place" = ${place}` : ALL}
            AND ${before ? Prisma.sql`(t."at", t."id") < (${before.at}::timestamptz, ${before.id}::uuid)` : ALL}`,
        },
        words ?? null,
        limit,
      ),

    /** One thread that an agent may open from the thread it works in. */
    threadFrom: async (conversationId: string, id: string) =>
      (
        await find<NamedAgent>(
          { which: Prisma.sql`c."id" = ${id}::uuid AND ${isOpenFrom(conversationId)}` },
          null,
          1,
        )
      ).at(0),

    /**
     * What people and agents wrote before this position, the newest first and at most `length`
     * characters of each. `from` leaves out the beginning of the first one.
     */
    messages: (
      conversationId: string,
      { before, from }: { before: number; from: number },
      { length, limit }: { length: number; limit: number },
    ) =>
      tx.$queryRaw<Array<WrittenWords>>`
        SELECT "position", "content"->>'by' AS "by", "content"->>'for' AS "for",
          coalesce("content"->'to', '[]') AS "to", "created_at" AS "at", length("words") AS "length",
          substr("words", CASE WHEN row_number() OVER newest = 1 THEN ${from}::int ELSE 0 END + 1, ${length}::int) AS "text"
        FROM "event"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "conversation_id" = ${conversationId}::uuid
          AND "words" <> '' AND "position" < ${before}::int
        WINDOW newest AS (ORDER BY "position" DESC)
        ORDER BY "position" DESC LIMIT ${limit}`,
  };
}
