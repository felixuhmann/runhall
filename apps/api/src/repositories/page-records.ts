import type { Prisma, Transaction } from "@company/db";
import { HIT } from "../domain/page.ts";
import { actorFields } from "./actor-records.ts";

interface PageRow {
  id: string;
  /** Null when the acting person cannot open the parent. */
  parentId: string | null;
  storedParentId: string | null;
  createdBy: string;
  trashedAt: Date | null;
  revision: number;
  title: string;
  body: string;
  savedBy: string;
  /** Null when a person saved it. */
  savedByFace: string | null;
  savedById: string;
  /** In which an agent saved it. */
  runId: string | null;
  /** The thread of that run, when the acting person can open it. */
  thread: { agentId: string; conversationId: string } | null;
  /** Whether the acting person may edit the agent that created the page. */
  canEditCreator: boolean;
  savedAt: Date;
  /** When its author began the current version. */
  startedAt: Date;
  /** Null when everyone can read the page. */
  selected: {
    readers: Array<{ userId: string; name: string }>;
    roles: Array<{ id: string; name: string }>;
  } | null;
}

/** How many characters of a page one snippet is chosen from. */
const SNIPPET_PART = 10_000;

const revisionFields = {
  number: true,
  title: true,
  createdAt: true,
  author: { select: actorFields },
  // Row-level security leaves out the run of a thread that the acting person cannot open.
  run: { select: { conversation: { select: { id: true, agentId: true } } } },
} satisfies Prisma.PageRevisionSelect;

/** Who saves a page. An agent does it in a run. */
export interface PageAuthor {
  id: string;
  runId: string | null;
}

/**
 * The pages of one workspace that the acting person can read, inside one transaction. Row-level
 * security leaves out the rest. A page and its text are read in one statement, because its access can
 * change between two.
 */
export function pageRecords(tx: Transaction, workspaceId: string) {
  const key = (id: string) => ({ workspaceId_id: { workspaceId, id } });
  return {
    /** Holds until the transaction ends, so that saves of one page take turns. */
    lock: async (id: string) => {
      await tx.$queryRaw`
        SELECT 1 FROM "page" WHERE "workspace_id" = ${workspaceId}::uuid AND "id" = ${id}::uuid FOR UPDATE`;
    },

    /** Also returns a page in Trash. */
    find: async (id: string) => {
      const [row] = await tx.$queryRaw<Array<PageRow>>`
        SELECT p."id", parent."id" AS "parentId", p."parent_id" AS "storedParentId",
          p."created_by" AS "createdBy", p."trashed_at" AS "trashedAt", p."revision",
          r."title", r."body", coalesce(account."name", author."name") AS "savedBy",
          author."face" AS "savedByFace", r."author_id" AS "savedById", r."run_id" AS "runId",
          CASE WHEN thread."agent_id" IS NOT NULL THEN json_build_object(
            'agentId', thread."agent_id", 'conversationId', thread."id"
          ) END AS "thread",
          can_edit_agent(p."created_by") AS "canEditCreator",
          r."created_at" AS "savedAt", r."started_at" AS "startedAt",
          CASE p."access" WHEN 'selected' THEN json_build_object(
            'readers', (
              SELECT coalesce(json_agg(json_build_object('userId', u."id", 'name', u."name") ORDER BY u."name", u."id"), '[]')
              FROM "page_reader" reader JOIN "user" u ON u."id" = reader."user_id"
              WHERE reader."workspace_id" = p."workspace_id" AND reader."page_id" = p."id"
            ),
            'roles', (
              SELECT coalesce(json_agg(json_build_object('id', role."id", 'name', role."name") ORDER BY role."name", role."id"), '[]')
              FROM "page_read_role" chosen JOIN "read_role" role
                ON role."workspace_id" = chosen."workspace_id" AND role."id" = chosen."role_id"
              WHERE chosen."workspace_id" = p."workspace_id" AND chosen."page_id" = p."id"
            )
          ) END AS "selected"
        FROM "page" p
        JOIN "page_revision" r
          ON r."workspace_id" = p."workspace_id" AND r."page_id" = p."id" AND r."number" = p."revision"
        JOIN "actor" author ON author."workspace_id" = r."workspace_id" AND author."id" = r."author_id"
        LEFT JOIN "user" account ON account."id" = author."user_id"
        LEFT JOIN "run" ON "run"."workspace_id" = r."workspace_id" AND "run"."id" = r."run_id"
        LEFT JOIN "conversation" thread
          ON thread."workspace_id" = "run"."workspace_id" AND thread."id" = "run"."conversation_id"
        LEFT JOIN "page" parent
          ON parent."workspace_id" = p."workspace_id" AND parent."id" = p."parent_id" AND parent."trashed_at" IS NULL
        WHERE p."workspace_id" = ${workspaceId}::uuid AND p."id" = ${id}::uuid`;
      return row;
    },

    /** Home first, then in the order people gave them. */
    live: () =>
      tx.$queryRaw<
        Array<{
          id: string;
          parentId: string | null;
          title: string;
          restricted: boolean;
          position: string;
        }>
      >`
        SELECT p."id", parent."id" AS "parentId", r."title",
          p."access" = 'selected' AS "restricted", p."position"::text AS "position"
        FROM "page" p
        JOIN "page_revision" r
          ON r."workspace_id" = p."workspace_id" AND r."page_id" = p."id" AND r."number" = p."revision"
        LEFT JOIN "page" parent
          ON parent."workspace_id" = p."workspace_id" AND parent."id" = p."parent_id" AND parent."trashed_at" IS NULL
        WHERE p."workspace_id" = ${workspaceId}::uuid AND p."trashed_at" IS NULL
        ORDER BY p."id" = p."workspace_id" DESC, p."position", p."id"`,

    /** Whether a page is `topId` or below it, also through pages the acting person cannot open. */
    isWithin: async (id: string, topId: string) => {
      const [row] = await tx.$queryRaw<Array<{ isWithin: boolean }>>`
        SELECT is_page_within(${id}::uuid, ${topId}::uuid) AS "isWithin"`;
      return row?.isWithin === true;
    },

    /** Puts a page between two positions. Null means that nothing is on that side. */
    place: async (
      id: string,
      { parentId, after, before }: Record<"parentId" | "after" | "before", string | null>,
    ) => {
      await tx.$executeRaw`
        UPDATE "page" SET "parent_id" = ${parentId}::uuid, "position" = coalesce(
          (${after}::numeric + ${before}::numeric) * 0.5,
          ${after}::numeric + 1,
          ${before}::numeric - 1,
          "position"
        )
        WHERE "workspace_id" = ${workspaceId}::uuid AND "id" = ${id}::uuid`;
    },

    trashed: () =>
      tx.$queryRaw<Array<{ id: string; title: string; trashedAt: Date }>>`
        SELECT p."id", r."title", p."trashed_at" AS "trashedAt"
        FROM "page" p
        JOIN "page_revision" r
          ON r."workspace_id" = p."workspace_id" AND r."page_id" = p."id" AND r."number" = p."revision"
        WHERE p."workspace_id" = ${workspaceId}::uuid AND p."trashed_at" IS NOT NULL
        ORDER BY p."trashed_at" DESC, p."id"`,

    /** Open to everyone at first. */
    create: async (
      { id: authorId, runId }: PageAuthor,
      {
        id,
        parentId,
        ...text
      }: { id: string; parentId: string | null; title: string; body: string },
    ) => {
      await tx.page.createMany({
        data: {
          workspaceId,
          id,
          parentId,
          access: "everyone",
          revision: 1,
          createdBy: authorId,
        },
      });
      await tx.pageRevision.createMany({
        data: { workspaceId, pageId: id, number: 1, authorId, runId, ...text },
      });
    },

    /** Stamped here because the transaction may have started long before it got the lock. */
    addRevision: async (
      { id: authorId, runId }: PageAuthor,
      {
        pageId,
        startedAt,
        ...revision
      }: { pageId: string; number: number; title: string; body: string; startedAt?: Date },
    ) => {
      const createdAt = new Date();
      await tx.pageRevision.createMany({
        data: {
          workspaceId,
          pageId,
          authorId,
          runId,
          createdAt,
          startedAt: startedAt ?? createdAt,
          ...revision,
        },
      });
      await tx.page.update({ where: key(pageId), data: { revision: revision.number } });
    },

    /** Only the acting person's own, and never the first or the current one. */
    deleteRevision: async (pageId: string, number: number) => {
      await tx.pageRevision.deleteMany({ where: { workspaceId, pageId, number } });
    },

    /** Null opens the page to everyone. The readers must include whoever is acting. */
    setReaders: async (
      pageId: string,
      selected: { readerIds: Array<string>; roleIds: Array<string> } | null,
    ) => {
      const { readerIds, roleIds } = selected ?? { readerIds: [], roleIds: [] };
      await tx.pageReader.createMany({
        data: readerIds.map((userId) => ({ workspaceId, pageId, userId })),
        skipDuplicates: true,
      });
      await tx.pageReadRole.createMany({
        data: roleIds.map((roleId) => ({ workspaceId, pageId, roleId })),
        skipDuplicates: true,
      });
      await tx.page.update({
        where: key(pageId),
        data: { access: selected ? "selected" : "everyone" },
      });
      await tx.pageReader.deleteMany({
        where: { workspaceId, pageId, userId: { notIn: readerIds } },
      });
      await tx.pageReadRole.deleteMany({
        where: { workspaceId, pageId, roleId: { notIn: roleIds } },
      });
    },

    setTrashedAt: (id: string, trashedAt: Date | null) =>
      tx.page.update({ where: key(id), data: { trashedAt } }),

    revisions: (pageId: string) =>
      tx.pageRevision.findMany({
        where: { workspaceId, pageId },
        select: revisionFields,
        orderBy: { number: "desc" },
      }),

    revision: (pageId: string, number: number) =>
      tx.pageRevision.findUnique({
        where: { workspaceId_pageId_number: { workspaceId, pageId, number } },
        select: { ...revisionFields, body: true },
      }),

    /**
     * Matches codes as written or English word forms. A snippet comes from the best part of the page,
     * because marking hits gets much slower as a text gets longer. It leaves out the Markdown of
     * links, headings, bold text and code.
     */
    search: (query: string, limit: number) =>
      tx.$queryRaw<Array<{ id: string; title: string; revision: number; snippet: string }>>`
        WITH wanted AS (
          SELECT websearch_to_tsquery('simple', ${query}) || websearch_to_tsquery('english', ${query}) AS "query"
        ), found AS MATERIALIZED (
          SELECT p."id", p."revision", r."title", r."body", wanted."query", ts_rank(r."search", wanted."query") AS "rank"
          FROM wanted, "page" p
          JOIN "page_revision" r
            ON r."workspace_id" = p."workspace_id" AND r."page_id" = p."id" AND r."number" = p."revision"
          WHERE p."workspace_id" = ${workspaceId}::uuid AND p."trashed_at" IS NULL
            AND r."search" @@ wanted."query"
          ORDER BY "rank" DESC, r."title", p."id"
          LIMIT ${limit}
        )
        SELECT "id", "title", "revision", ts_headline(
          'english',
          regexp_replace(
            regexp_replace(part."text", '!?\\[([^][\\n]*)\\]\\([^()\\s]*\\)', '\\1', 'g'),
            '^#{1,6} |\\*\\*|\`|<page:[^>\\n]*>', '', 'gn'
          ),
          "query",
          ${`StartSel=${HIT.start}, StopSel=${HIT.end}, MinWords=15, MaxWords=35`}
        ) AS "snippet"
        FROM found, LATERAL (
          SELECT substr("body", start, ${SNIPPET_PART}::int) AS "text"
          FROM generate_series(1, greatest(length("body"), 1), ${SNIPPET_PART}::int) start
          ORDER BY ts_rank(
            to_tsvector('simple', substr("body", start, ${SNIPPET_PART}::int))
              || to_tsvector('english', substr("body", start, ${SNIPPET_PART}::int)),
            "query"
          ) DESC, start
          LIMIT 1
        ) part
        ORDER BY "rank" DESC, "title", "id"`,
  };
}
