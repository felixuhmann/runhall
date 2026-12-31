import type { Prisma, Transaction } from "@company/db";
import { mentionedIn } from "@company/shared";
import { actorFields, authorOf, namesOf, runFields, threadOf } from "../../database/actors.ts";

export interface IssueNewsRow {
  issue: { id: string; number: number; title: string };
  position: number;
  kind: "comment" | "assigned" | "closed";
  by: { name: string; face: string | null };
  at: Date;
  /** Only of a comment. */
  body: string | null;
  isMention: boolean;
  /** Only of an issue that was closed. */
  to: string | null;
}

/**
 * The comments of issues, who follows them and what is new there. All that writes needs the lock of
 * the issue.
 */
export function commentRecords(tx: Transaction, workspaceId: string) {
  return {
    /** Also returns one that was deleted, whose `body` is null. */
    find: (issueId: string, id: string) =>
      tx.issueComment.findUnique({
        where: { workspaceId_issueId_id: { workspaceId, issueId, id } },
        select: { id: true, parentId: true, authorId: true, body: true },
      }),

    add: async (comment: Omit<Prisma.IssueCommentCreateManyInput, "workspaceId">) => {
      await tx.issueComment.createMany({ data: { workspaceId, ...comment } });
    },

    edit: async (issueId: string, id: string, body: string) => {
      await tx.issueComment.updateMany({
        where: { workspaceId, issueId, id },
        data: { body, editedAt: new Date() },
      });
    },

    remove: async (issueId: string, id: string) => {
      await tx.issueComment.updateMany({
        where: { workspaceId, issueId, id },
        data: { body: null },
      });
    },

    /** The oldest first, also those that were deleted, and what whoever they name is called now. */
    list: async (issueId: string) => {
      const rows = await tx.issueComment.findMany({
        where: { workspaceId, issueId },
        select: {
          id: true,
          parentId: true,
          authorId: true,
          body: true,
          createdAt: true,
          editedAt: true,
          author: { select: actorFields },
          run: { select: runFields },
        },
        orderBy: { position: "asc" },
      });
      const comments = rows.map((row) => ({ row, named: mentionedIn(row.body ?? "") }));
      const nameOf = await namesOf(
        tx,
        workspaceId,
        comments.flatMap(({ named }) => named.map(({ id }) => id)),
      );
      const all = comments.map(
        ({ row: { author, run, createdAt, editedAt, ...comment }, named }) => ({
          ...comment,
          by: authorOf(author),
          at: createdAt.toISOString(),
          mentions: named.map((it) => ({ ...it, name: nameOf(it.id) })),
          editedAt: editedAt?.toISOString() ?? null,
          thread: threadOf(run),
        }),
      );
      return { comments: all, nameOf };
    },

    /** The number for the next event or comment that can be news. */
    nextNews: async (issueId: string) => {
      const { news } = await tx.issue.update({
        where: { workspaceId_id: { workspaceId, id: issueId } },
        data: { news: { increment: 1 } },
        select: { news: true },
      });
      return news;
    },

    /**
     * Makes these people follow the issue, with everything after `seen` as news. Whoever follows it
     * already or stopped stays as they are. An agent follows nothing.
     */
    follow: async (issueId: string, userIds: Array<string>, seen: number) => {
      await tx.$executeRaw`
        INSERT INTO "issue_follower" ("workspace_id", "issue_id", "user_id", "following", "seen")
        SELECT "workspace_id", ${issueId}::uuid, "user_id", true, ${seen} FROM "membership"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "user_id" = ANY(${userIds}::uuid[])
        ON CONFLICT DO NOTHING`;
    },

    /** Whoever follows again does not get what happened meanwhile. */
    setFollowing: async (issueId: string, userId: string, following: boolean, news: number) => {
      await tx.$executeRaw`
        INSERT INTO "issue_follower" AS f ("workspace_id", "issue_id", "user_id", "following", "seen")
        VALUES (${workspaceId}::uuid, ${issueId}::uuid, ${userId}::uuid, ${following}, ${news})
        ON CONFLICT ("workspace_id", "issue_id", "user_id") DO UPDATE SET
          "following" = excluded."following",
          "seen" = CASE WHEN excluded."following" AND NOT f."following" THEN excluded."seen" ELSE f."seen" END`;
    },

    /** Never goes back. Does nothing for someone without a row, for whom nothing is news. */
    read: async (issueId: string, userId: string, through: number) => {
      await tx.issueFollower.updateMany({
        where: { workspaceId, issueId, userId, seen: { lt: through } },
        data: { seen: through },
      });
    },

    /**
     * What others did since this person saw each issue, for the `limit` issues with the newest news.
     * The newest first. An assignment to them and a comment that named them when it was written reach
     * them also after they stopped following.
     */
    news: async (userId: string, limit: number) => {
      const rows = await tx.$queryRaw<Array<IssueNewsRow>>`
        WITH fresh AS MATERIALIZED (
          SELECT f."issue_id", n.* FROM "issue_follower" f
          JOIN "issue" i ON i."workspace_id" = f."workspace_id" AND i."id" = f."issue_id"
            AND i."trashed_at" IS NULL AND i."news" > f."seen"
          CROSS JOIN LATERAL (
            SELECT c."position", 'comment' AS "kind", c."author_id" AS "by", c."created_at" AS "at", c."body",
              f."user_id" = ANY(c."named") AS "isMention", NULL AS "to"
            FROM "issue_comment" c
            WHERE c."workspace_id" = f."workspace_id" AND c."issue_id" = f."issue_id"
              AND c."position" > f."seen" AND c."body" IS NOT NULL
            UNION ALL
            SELECT e."position", CASE e."kind" WHEN 'assignee' THEN 'assigned' ELSE 'closed' END,
              e."actor_id", e."created_at", NULL, false, e."detail"->>'to'
            FROM "work_event" e
            WHERE e."workspace_id" = f."workspace_id" AND e."issue_id" = f."issue_id" AND e."position" > f."seen"
          ) n
          WHERE f."workspace_id" = ${workspaceId}::uuid AND f."user_id" = ${userId}::uuid
            AND n."by" <> f."user_id"
            AND CASE n."kind" WHEN 'assigned' THEN n."to" = f."user_id"::text ELSE f."following" OR n."isMention" END
        ), newest AS (
          SELECT "issue_id" FROM fresh GROUP BY "issue_id" ORDER BY max("at") DESC, "issue_id" LIMIT ${limit}
        )
        SELECT json_build_object('id', i."id", 'number', i."number", 'title', r."title") AS "issue",
          n."position", n."kind", n."at", n."body", n."isMention", n."to",
          json_build_object('name', coalesce(account."name", author."name"), 'face', author."face") AS "by"
        FROM fresh n
        JOIN newest ON newest."issue_id" = n."issue_id"
        JOIN "issue" i ON i."workspace_id" = ${workspaceId}::uuid AND i."id" = n."issue_id"
        JOIN "issue_revision" r
          ON r."workspace_id" = i."workspace_id" AND r."issue_id" = i."id" AND r."number" = i."revision"
        JOIN "actor" author ON author."workspace_id" = i."workspace_id" AND author."id" = n."by"
        LEFT JOIN "user" account ON account."id" = author."user_id"
        ORDER BY n."at" DESC, n."position" DESC`;
      return {
        rows,
        nameOf: await namesOf(
          tx,
          workspaceId,
          rows.flatMap(({ body }) => mentionedIn(body ?? "")).map(({ id }) => id),
        ),
      };
    },
  };
}
