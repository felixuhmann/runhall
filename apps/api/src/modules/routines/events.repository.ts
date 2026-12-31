import { Prisma } from "@company/db";
import type { Transaction } from "@company/db";
import type { Happened, RoutineEvent } from "@company/shared";
import type { Noted, Start } from "./happenings.rules.ts";

type Read = Omit<Happened, "event" | "at"> & { at: Date };

/**
 * The starts of a routine as `when` keeps them, with what each filter names as it is called now. The name
 * is null once that is gone.
 */
export const NAMED_STARTS = Prisma.sql`(
  SELECT jsonb_agg(CASE WHEN one."value"->>'on' = 'event' THEN one."value" || jsonb_build_object('only', (
    SELECT coalesce(jsonb_object_agg(f."key", CASE WHEN f."value" ? 'id' THEN f."value" || jsonb_build_object('name', CASE f."key"
      WHEN 'stage' THEN (SELECT s."name" FROM "deal_stage" s WHERE s."workspace_id" = "routine"."workspace_id" AND s."id" = (f."value"->>'id')::uuid)
      WHEN 'label' THEN (SELECT l."name" FROM "label" l WHERE l."workspace_id" = "routine"."workspace_id" AND l."id" = (f."value"->>'id')::uuid)
      WHEN 'project' THEN (SELECT p."name" FROM "project" p WHERE p."workspace_id" = "routine"."workspace_id" AND p."id" = (f."value"->>'id')::uuid)
      ELSE (
        SELECT u."name" FROM "membership" m JOIN "user" u ON u."id" = m."user_id"
        WHERE m."workspace_id" = "routine"."workspace_id" AND m."user_id" = (f."value"->>'id')::uuid
      ) END) ELSE f."value" END), '{}') FROM jsonb_each(one."value"->'only') f
  )) ELSE one."value" END ORDER BY one."ordinality")
  FROM jsonb_array_elements("when") WITH ORDINALITY one
)`;

/** What starts routines when something happens. Row-level security hides what whoever acts cannot open. */
export function eventRecords(tx: Transaction, workspaceId: string) {
  return {
    /** What this transaction changes starts no routine, because a routine does it. */
    startNone: async () => {
      await tx.$executeRaw`SELECT set_config('app.starts_no_routine', 'on', true)`;
    },

    /**
     * What happened in the workspace and no other worker has now, the oldest first, with what the filters
     * of routines ask for. Holds them until the transaction ends. A stage and a status are what it got by
     * that, and an issue that was added has the labels that it was added with. The first change after
     * that says what these were, and without one they are as now. The rest is as it is now.
     */
    happenings: (limit: number) =>
      tx.$queryRaw<Array<Noted>>`
        WITH h AS MATERIALIZED (
          SELECT * FROM "happening" WHERE "workspace_id" = ${workspaceId}::uuid
          ORDER BY "at", "id" LIMIT ${limit} FOR UPDATE SKIP LOCKED
        )
        SELECT h."source", h."id"::text, h."at", coalesce(e."kind", s."kind"::text) AS "kind", CASE
            WHEN i."id" IS NOT NULL THEN 'issue'
            WHEN d."id" IS NOT NULL THEN 'deal'
            WHEN c."id" IS NOT NULL THEN 'contact'
            WHEN s."company_id" IS NOT NULL THEN 'company'
          END AS "about",
          coalesce((e."detail"->>'added')::boolean, (
            SELECT r."is_new" FROM "sales_import_record" r WHERE r."workspace_id" = h."workspace_id"
              AND r."import_id" = (e."detail"->>'importId')::uuid AND r."contact_id" = e."contact_id"
          ), (
            SELECT r."is_new" FROM "sales_import_record" r WHERE r."workspace_id" = h."workspace_id"
              AND r."import_id" = (e."detail"->>'importId')::uuid AND r."deal_id" = e."deal_id"
          ), false) AS "isAdded",
          coalesce(CASE WHEN e."kind" = 'status' THEN e."detail"->>'to' END, (
            SELECT moved."detail"->>'from' FROM "work_event" moved
            WHERE moved."workspace_id" = h."workspace_id" AND moved."issue_id" = i."id" AND moved."kind" = 'status'
            ORDER BY moved."created_at" LIMIT 1
          ), i."status"::text) AS "status",
          coalesce(CASE WHEN e."kind" = 'stage' THEN e."detail"->'to'->>'id' END, (
            SELECT moved."detail"->'from'->>'id' FROM "work_event" moved
            WHERE moved."workspace_id" = h."workspace_id" AND moved."deal_id" = d."id" AND moved."kind" = 'stage'
            ORDER BY moved."created_at" LIMIT 1
          ), d."stage_id"::text) AS "stage",
          i."project_id"::text AS "project", i."assignee_id"::text AS "assignee",
          coalesce(d."owner_id", c."owner_id")::text AS "owner",
          e."detail"->'label'->>'id' AS "label",
          ARRAY(
            SELECT l."label_id"::text FROM "issue_label" l
            WHERE l."workspace_id" = h."workspace_id" AND l."issue_id" = i."id" AND NOT EXISTS (
              SELECT 1 FROM "work_event" given
              WHERE h."source" = 'issue_revision' AND given."workspace_id" = h."workspace_id"
                AND given."issue_id" = i."id" AND given."kind" = 'label'
                AND given."detail"->'label'->>'id' = l."label_id"::text
            )
            UNION ALL
            SELECT had."id" FROM (
              SELECT DISTINCT ON (given."detail"->'label'->>'id') given."detail"->'label'->>'id' AS "id",
                given."detail"->>'added' = 'false' AS "isTaken"
              FROM "work_event" given
              WHERE h."source" = 'issue_revision' AND given."workspace_id" = h."workspace_id"
                AND given."issue_id" = i."id" AND given."kind" = 'label'
              ORDER BY given."detail"->'label'->>'id', given."created_at"
            ) had WHERE had."isTaken"
            UNION ALL
            SELECT l."label_id"::text FROM "deal_label" l
            WHERE l."workspace_id" = h."workspace_id" AND l."deal_id" = d."id"
          ) AS "labels"
        FROM h
        LEFT JOIN "work_event" e ON h."source" = 'work_event' AND e."workspace_id" = h."workspace_id" AND e."id" = h."id"
        LEFT JOIN "issue_comment" k ON h."source" = 'issue_comment' AND k."workspace_id" = h."workspace_id" AND k."id" = h."id"
        LEFT JOIN "sales_activity" s ON h."source" = 'sales_activity' AND s."workspace_id" = h."workspace_id" AND s."id" = h."id"
        LEFT JOIN "issue" i ON i."workspace_id" = h."workspace_id"
          AND i."id" = CASE h."source" WHEN 'issue_revision' THEN h."id" ELSE coalesce(e."issue_id", k."issue_id") END
        LEFT JOIN "deal" d ON d."workspace_id" = h."workspace_id" AND d."id" = coalesce(e."deal_id", s."deal_id")
        LEFT JOIN "contact" c ON c."workspace_id" = h."workspace_id" AND c."id" = e."contact_id"
        ORDER BY h."at", h."id"`,

    /** Every routine that is on and waits for events, also one that whoever acts cannot open. */
    listening: () =>
      tx.$queryRaw<Array<{ id: string; when: unknown }>>`SELECT * FROM listening_routines()`,

    /** What started a routine since then, or was beyond the limit. */
    startedBy: (routineId: string, since: Date) =>
      tx.$queryRaw<Array<Start>>`
        SELECT "event_id"::text AS "id", "due_at" AS "at", "outcome"->>'because' IS NOT DISTINCT FROM 'limit' AS "isLimit"
        FROM "routine_run" WHERE "workspace_id" = ${workspaceId}::uuid AND "routine_id" = ${routineId}::uuid
          AND "event_id" IS NOT NULL AND "due_at" > ${since}`,

    /** Once nothing waits for it any more. */
    forget: async (happenings: Array<Pick<Noted, "source" | "id">>) => {
      await tx.$executeRaw`
        DELETE FROM "happening" h USING unnest(
          ${happenings.map(({ source }) => source)}::text[], ${happenings.map(({ id }) => id)}::uuid[]
        ) AS done("source", "id")
        WHERE h."workspace_id" = ${workspaceId}::uuid AND h."source" = done."source" AND h."id" = done."id"`;
    },

    /** Null when it is gone, in Trash or out of sight. `from` and `to` of a status are as they are kept. */
    happened: async (event: RoutineEvent, eventId: string) => {
      const [found] = await tx.$queryRaw<Array<Read>>`
        SELECT it."at", coalesce(u."name", a."name") AS "by", it."from", it."to", it."text", CASE
          WHEN i."id" IS NOT NULL THEN jsonb_build_object('kind', 'issue', 'key', w."issue_prefix" || '-' || i."number", 'title', v."title")
          WHEN d."id" IS NOT NULL THEN jsonb_build_object('kind', 'deal', 'id', d."id", 'name', d."name")
          WHEN c."id" IS NOT NULL THEN jsonb_build_object('kind', 'contact', 'id', c."id", 'name', c."name")
          ELSE jsonb_build_object('kind', 'company', 'id', o."id", 'name', o."name")
        END AS "subject"
        FROM (
          SELECT "created_at", "actor_id", "issue_id", "deal_id", "contact_id", NULL::uuid,
            CASE "kind" WHEN 'stage' THEN "detail"->'from'->>'name' ELSE "detail"->>'from' END,
            CASE "kind" WHEN 'stage' THEN "detail"->'to'->>'name' WHEN 'label' THEN "detail"->'label'->>'name'
              ELSE "detail"->>'to' END, NULL
          FROM "work_event" WHERE "workspace_id" = ${workspaceId}::uuid AND "id" = ${eventId}::uuid
          UNION ALL
          SELECT "created_at", "author_id", "issue_id", NULL, NULL, NULL, NULL, NULL, NULL
          FROM "issue_revision" WHERE "workspace_id" = ${workspaceId}::uuid AND "issue_id" = ${eventId}::uuid AND "number" = 1
          UNION ALL
          SELECT "created_at", "author_id", "issue_id", NULL, NULL, NULL, NULL, NULL, "body"
          FROM "issue_comment" WHERE ${event} = 'comment_added' AND "workspace_id" = ${workspaceId}::uuid
            AND "id" = ${eventId}::uuid AND "body" IS NOT NULL
          UNION ALL
          SELECT "created_at", "author_id", NULL, "deal_id", NULL, "company_id", NULL, NULL, "body"
          FROM "sales_activity" WHERE "workspace_id" = ${workspaceId}::uuid AND "id" = ${eventId}::uuid AND "body" IS NOT NULL
        ) it("at", "actor_id", "issue_id", "deal_id", "contact_id", "company_id", "from", "to", "text")
        JOIN "workspace" w ON w."id" = ${workspaceId}::uuid
        JOIN "actor" a ON a."workspace_id" = w."id" AND a."id" = it."actor_id"
        LEFT JOIN "user" u ON u."id" = a."user_id"
        LEFT JOIN "issue" i ON i."workspace_id" = w."id" AND i."id" = it."issue_id" AND i."trashed_at" IS NULL
        LEFT JOIN "issue_revision" v ON v."workspace_id" = w."id" AND v."issue_id" = i."id" AND v."number" = i."revision"
        LEFT JOIN "deal" d ON d."workspace_id" = w."id" AND d."id" = it."deal_id" AND d."trashed_at" IS NULL
        LEFT JOIN "contact" c ON c."workspace_id" = w."id" AND c."id" = it."contact_id" AND c."trashed_at" IS NULL
        LEFT JOIN "company" o ON o."workspace_id" = w."id" AND o."id" = it."company_id" AND o."trashed_at" IS NULL
        WHERE num_nonnulls(i."id", d."id", c."id", o."id") > 0`;
      return found ? { ...found, event } : null;
    },
  };
}
