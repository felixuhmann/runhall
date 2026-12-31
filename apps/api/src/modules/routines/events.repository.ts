import { Prisma } from "@company/db";
import type { Transaction } from "@company/db";
import { routineEvent } from "@company/shared";
import type { Happened } from "@company/shared";

/** A run that an event started and that no worker began yet. */
export interface Waiting {
  id: string;
  event: string;
  eventId: string;
  dueAt: Date;
}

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

    /** Undefined once it began or ended. */
    waiting: async (id: string) => {
      const [run] = await tx.$queryRaw<Array<Waiting>>`
        SELECT "id", "event", "event_id" AS "eventId", "due_at" AS "dueAt" FROM "routine_run"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "id" = ${id}::uuid
          AND "conversation_id" IS NULL AND "outcome" IS NULL`;
      return run;
    },

    /** Gives it the thread in which it works. */
    begin: async (id: string, conversationId: string) => {
      await tx.routineRun.updateMany({ where: { workspaceId, id }, data: { conversationId } });
    },

    /** Null when it is gone, in Trash or out of sight. `from` and `to` of a status are as they are kept. */
    happened: async ({ event, eventId }: Pick<Waiting, "event" | "eventId">) => {
      const [found] = await tx.$queryRaw<Array<Read>>`
        SELECT it."at", coalesce(u."name", a."name") AS "by", it."from", it."to", it."text", CASE
          WHEN i."id" IS NOT NULL THEN jsonb_build_object('kind', 'issue', 'key', w."issue_prefix" || '-' || i."number", 'title', v."title")
          WHEN d."id" IS NOT NULL THEN jsonb_build_object('kind', 'deal', 'id', d."id", 'name', d."name")
          WHEN c."id" IS NOT NULL THEN jsonb_build_object('kind', 'contact', 'id', c."id", 'name', c."name")
          ELSE jsonb_build_object('kind', 'company', 'id', o."id", 'name', o."name")
        END AS "subject"
        FROM (
          SELECT "created_at", "actor_id", "issue_id", "deal_id", "contact_id", NULL::uuid,
            "detail"->>'from', coalesce("detail"->>'to', "detail"->'label'->>'name'), NULL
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
      return found ? { ...found, event: routineEvent.parse(event) } : null;
    },
  };
}
