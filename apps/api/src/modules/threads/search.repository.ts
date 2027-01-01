import { Prisma } from "@company/db";
import type { Transaction } from "@company/db";
import { THREAD_NAME_LENGTH } from "@company/shared";
import { closeToBest, foundIn, ranked, rankedBy } from "../../database/ranking.ts";
import type { Wanted } from "../../database/ranking.ts";
import { threadsWhere } from "./threads.repository.ts";
import type { Place } from "./threads.rules.ts";
import type { ThreadCursor, ThreadStatus } from "./threads.schemas.ts";

interface NamedAgent {
  id: string;
  name: string;
  face: string;
}

interface FoundThread {
  id: string;
  title: string;
  agent: NamedAgent;
  status: ThreadStatus;
  place: Place;
  at: Date;
  /** The agent whose task it is. */
  handedOverBy: string | null;
  /** The passage that fits best. Null without words to look for. */
  hit: { position: number; text: string; found: Array<string>; copied: CopiedFrom | null } | null;
}

/** Who wrote a message in a private thread, before it was copied. */
interface CopiedFrom {
  by: string;
  for: string | null;
  isAnswer: boolean;
}

interface WrittenWords {
  position: number;
  /** Null for the agent of the thread. */
  by: string | null;
  for: string | null;
  to: Array<string>;
  copied: CopiedFrom | null;
  /** When it was written, also before it was copied. */
  at: Date;
  text: string;
  /** Of the whole message, in characters as PostgreSQL counts them. */
  length: number;
}

const ALL = Prisma.sql`true`;

/** `CopiedFrom` of the event `e`. */
const COPIED = Prisma.sql`
  CASE e."kind" WHEN 'copied' THEN json_build_object(
    'by', e."content"->'by', 'for', e."content"->'for', 'isAnswer', e."content"->'isAnswer') END`;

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

/**
 * What people find leaves out the runs of routines that had nothing to say, with the tasks below them,
 * like every list. Only the history of a routine leads there. Worked out once, not for each thread.
 */
const isHeard = (workspaceId: string) => Prisma.sql`c."id" NOT IN (
  WITH RECURSIVE quiet AS (
    SELECT q."id" FROM "conversation" q WHERE q."workspace_id" = ${workspaceId}::uuid AND q."is_quiet"
    UNION SELECT t."conversation_id" FROM quiet
    JOIN "task" t ON t."workspace_id" = ${workspaceId}::uuid AND t."caller_conversation_id" = quiet."id"
    WHERE t."conversation_id" IS NOT NULL
  ) SELECT "id" FROM quiet
)`;

/** Finds and reads threads, as far as row-level security shows them to whoever acts. */
export function searchRecords(tx: Transaction, workspaceId: string) {
  /**
   * With words the best match first, and otherwise the newest activity. `which` chooses by the
   * thread `c` itself, and `where` by what `threadsWhere` works out for it as `t`. Without `where`,
   * that work is done only for those that are returned.
   */
  const find = (
    { which = ALL, where, skip = 0 }: { which?: Prisma.Sql; where?: Prisma.Sql; skip?: number },
    wanted: Wanted | null,
    limit: number,
  ) => {
    const chosen = Prisma.sql`c."workspace_id" = ${workspaceId}::uuid AND ${which}`;
    const fitting = where
      ? Prisma.sql`SELECT "owner" FROM best`
      : Prisma.sql`SELECT "owner" FROM best ORDER BY "fit" DESC, "owner" LIMIT ${skip + limit}`;
    const matching = wanted
      ? Prisma.sql`${ranked(wanted, {
          seen: Prisma.sql`SELECT c."id" FROM "conversation" c WHERE ${chosen}`,
          of: "conversation_id",
        })},
        matching AS MATERIALIZED (
          SELECT t.*, best."fit", best."passage" FROM best
          JOIN (${threadsWhere(Prisma.sql`c."workspace_id" = ${workspaceId}::uuid AND c."id" IN (${fitting})`)}) t
            ON t."id" = best."owner"
          WHERE ${where ?? ALL}
        )`
      : Prisma.sql`matching AS MATERIALIZED (SELECT * FROM (${threadsWhere(chosen)}) t WHERE ${where ?? ALL})`;
    const order = wanted ? Prisma.sql`"fit" DESC, "id"` : Prisma.sql`"at" DESC, "id" DESC`;
    const query = () => tx.$queryRaw<Array<FoundThread>>`
      WITH ${matching},
      page AS MATERIALIZED (
        SELECT t.*, ${STATUS} AS "turn" FROM matching t
        WHERE ${wanted ? closeToBest(Prisma.sql`matching`) : ALL}
        ORDER BY ${order} LIMIT ${limit} OFFSET ${skip}
      )
      SELECT page."id", coalesce(page."title", CASE first."kind" WHEN 'task' THEN first."content"->>'title' END,
          left(first."words", ${THREAD_NAME_LENGTH})) AS "title",
        json_build_object('id', a."id", 'name', a."name", 'face', a."face") AS "agent",
        page."turn" AS "status", page."place", page."at",
        CASE first."kind" WHEN 'task' THEN s."name" END AS "handedOverBy",
        ${
          wanted
            ? Prisma.sql`(
                SELECT json_build_object('position', p."position", 'text', p."text",
                  'found', ${foundIn}, 'copied', (
                    SELECT ${COPIED} FROM "event" e WHERE e."workspace_id" = ${workspaceId}::uuid
                      AND e."conversation_id" = p."conversation_id" AND e."position" = p."position"
                  ))
                FROM "passage" p WHERE p."workspace_id" = ${workspaceId}::uuid AND p."id" = page."passage"
              )`
            : Prisma.sql`NULL`
        } AS "hit"
      FROM page
      -- The limit makes the database look it up for each thread, in place of reading all of them.
      CROSS JOIN LATERAL (
        SELECT * FROM "event" e WHERE e."workspace_id" = ${workspaceId}::uuid
          AND e."conversation_id" = page."id" AND e."position" = 1 LIMIT 1
      ) first
      JOIN "actor" s ON s."workspace_id" = ${workspaceId}::uuid AND s."id" = page."started_by"
      JOIN "actor" a ON a."workspace_id" = ${workspaceId}::uuid AND a."id" = page."agent_id"
      ORDER BY ${wanted ? Prisma.sql`page."fit" DESC, page."id"` : Prisma.sql`page."at" DESC, page."id" DESC`}`;
    return wanted ? rankedBy(tx, query) : query();
  };

  return {
    /** What a person finds. */
    threads: (wanted: Wanted, limit: number) =>
      find({ which: isHeard(workspaceId) }, wanted, limit),

    /** What an agent finds from the thread it works in, without that thread. */
    threadsFrom: (
      conversationId: string,
      {
        agentId,
        status,
        place,
        before,
      }: {
        agentId?: string | undefined;
        status?: ThreadStatus | undefined;
        place?: Place | undefined;
        before?: ThreadCursor | undefined;
      },
      wanted: Wanted | null,
      limit: number,
    ) =>
      find(
        {
          which: Prisma.sql`c."id" <> ${conversationId}::uuid AND ${isOpenFrom(conversationId)}
            AND ${agentId ? Prisma.sql`c."agent_id" = ${agentId}::uuid` : ALL}`,
          where: Prisma.sql`${status ? Prisma.sql`${STATUS} = ${status}` : ALL}
            AND ${place ? Prisma.sql`t."place" = ${place}` : ALL}
            AND ${
              before && "at" in before
                ? Prisma.sql`(t."at", t."id") < (${before.at}::timestamptz, ${before.id}::uuid)`
                : ALL
            }`,
          skip: before && "skip" in before ? before.skip : 0,
        },
        wanted,
        limit,
      ),

    /** One thread that an agent may open from the thread it works in. */
    threadFrom: async (conversationId: string, id: string) =>
      (
        await find(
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
          coalesce("content"->'to', '[]') AS "to", ${COPIED} AS "copied",
          CASE "kind" WHEN 'copied' THEN ("content"->>'at')::timestamptz ELSE "created_at" END AS "at",
          length("words") AS "length",
          substr("words", CASE WHEN row_number() OVER newest = 1 THEN ${from}::int ELSE 0 END + 1, ${length}::int) AS "text"
        FROM "event" e
        WHERE "workspace_id" = ${workspaceId}::uuid AND "conversation_id" = ${conversationId}::uuid
          AND "words" <> '' AND "position" < ${before}::int
        WINDOW newest AS (ORDER BY "position" DESC)
        ORDER BY "position" DESC LIMIT ${limit}`,
  };
}
