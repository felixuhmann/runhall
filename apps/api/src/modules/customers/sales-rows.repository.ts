import { Prisma } from "@company/db";
import type { Transaction } from "@company/db";
import { actorFields, authorOf, runFields, threadOf } from "../../database/actors.ts";

type Owned = "company" | "contact" | "deal";
interface Named {
  id: string;
  name: string;
}
type Target = { kind: "page"; pageId: string } | { kind: "web"; url: string; title: string };

/** Frees what is about to be purged of this workspace. Needs the workspace alone. */
export const purgeExpired = (tx: Transaction, workspaceId: string) =>
  tx.$executeRaw`SELECT purge_expired_customers(${workspaceId}::uuid)`;

/** The history of one company, contact or deal, the oldest first. */
export const historyOf = async <Event>(
  tx: Transaction,
  where: Prisma.WorkEventWhereInput,
  parse: (event: { kind: string; detail: unknown }) => Event,
) =>
  (
    await tx.workEvent.findMany({
      where,
      select: {
        kind: true,
        detail: true,
        dealId: true,
        createdAt: true,
        actor: { select: actorFields },
        run: { select: runFields },
      },
      orderBy: { createdAt: "asc" },
    })
  ).map(({ kind, detail, dealId, createdAt, actor, run }) => ({
    ...parse({ kind, detail }),
    dealId,
    by: authorOf(actor),
    at: createdAt.toISOString(),
    thread: threadOf(run),
  }));

/** The newest of these calls, meetings and emails, for a column. `activity` selects rows of `sales_activity`. */
export const lastContactAmong = (activity: Prisma.Sql) => Prisma.sql`(
  SELECT json_build_object('kind', a."kind", 'day', a."day") FROM (${activity}) a
  WHERE a."day" IS NOT NULL AND a."body" IS NOT NULL
  ORDER BY a."day" DESC, a."created_at" DESC LIMIT 1
)`;

/** The ID that a company or contact has since it was merged into another one, or its own. */
export const idNow = (workspaceId: string, kind: "company" | "contact", id: string) => Prisma.sql`
  coalesce((
    SELECT ${Prisma.raw(`"${kind}_id"`)} FROM "former_customer"
    WHERE "workspace_id" = ${workspaceId}::uuid AND "id" = ${id}::uuid
  ), ${id}::uuid)`;

/** The names of these companies and contacts, also of those in Trash and of merged ones. */
export async function customerNames(tx: Transaction, workspaceId: string, ids: Array<string>) {
  const rows = await tx.$queryRaw<Array<Named>>`
    WITH wanted AS (
      SELECT w."id", coalesce(f."company_id", f."contact_id", w."id") AS "now"
      FROM unnest(${ids}::uuid[]) AS w("id")
      LEFT JOIN "former_customer" f ON f."workspace_id" = ${workspaceId}::uuid AND f."id" = w."id"
    )
    SELECT w."id", c."name" FROM wanted w
    JOIN "company" c ON c."workspace_id" = ${workspaceId}::uuid AND c."id" = w."now"
    UNION
    SELECT w."id", k."name" FROM wanted w
    JOIN "contact" k ON k."workspace_id" = ${workspaceId}::uuid AND k."id" = w."now"`;
  const names = new Map(rows.map(({ id, name }) => [id, name]));
  return (id: string) => names.get(id) ?? null;
}

/**
 * For someone who leaves. What they own loses its owner, also in Trash, and says so. A deal that was
 * won or lost keeps the name.
 */
export async function releaseOwned(
  tx: Transaction,
  workspaceId: string,
  kind: Owned,
  userId: string,
) {
  const detail = JSON.stringify({ userId });
  await tx.$executeRaw`
    WITH cleared AS (
      UPDATE ${Prisma.raw(`"${kind}"`)} SET "owner_id" = NULL
      WHERE "workspace_id" = ${workspaceId}::uuid AND "owner_id" = ${userId}::uuid
        ${kind === "deal" ? Prisma.sql`AND "state" = 'open'` : Prisma.empty}
      RETURNING "id"
    )
    INSERT INTO "work_event" ("workspace_id", ${Prisma.raw(`"${kind}_id"`)}, "actor_id", "kind", "detail")
    SELECT ${workspaceId}::uuid, "id", scope_actor(), 'owner_left', ${detail}::jsonb FROM cleared`;
}

/** What goes to Trash with a company, or comes back with it. Returns the IDs. */
export async function trashAlong(
  tx: Transaction,
  workspaceId: string,
  kind: "contact" | "deal",
  companyId: string,
  trashedAt: Date | null,
) {
  const rows = await tx.$queryRaw<Array<{ id: string }>>`
    UPDATE ${Prisma.raw(`"${kind}"`)}
    SET "trashed_at" = ${trashedAt}, "trashed_with_company" = ${trashedAt !== null}
    WHERE "workspace_id" = ${workspaceId}::uuid AND "company_id" = ${companyId}::uuid
      AND ${trashedAt ? Prisma.sql`"trashed_at" IS NULL` : Prisma.sql`"trashed_with_company"`}
    RETURNING "id"`;
  return rows.map(({ id }) => id);
}

/** The contacts or deals in Trash, the last one first. `withCompany` is what took them along. */
export const trashedOf = (tx: Transaction, workspaceId: string, kind: "contact" | "deal") =>
  tx.$queryRaw<Array<Named & { trashedAt: Date; withCompany: Named | null }>>`
    SELECT t."id", t."name", t."trashed_at" AS "trashedAt", CASE WHEN t."trashed_with_company"
      THEN json_build_object('id', c."id", 'name', c."name") END AS "withCompany"
    FROM ${Prisma.raw(`"${kind}"`)} t
    LEFT JOIN "company" c ON c."workspace_id" = t."workspace_id" AND c."id" = t."company_id"
    WHERE t."workspace_id" = ${workspaceId}::uuid AND t."trashed_at" IS NOT NULL
    ORDER BY t."trashed_at" DESC, lower(t."name"), t."id"`;

/** The pages and web addresses of companies or of deals. */
export function salesLinks(tx: Transaction, workspaceId: string, kind: "company" | "deal") {
  const column = Prisma.raw(`"${kind}_id"`);
  const of = (id: string) => (kind === "company" ? { companyId: id } : { dealId: id });
  return {
    /**
     * What it links to and the acting person can open, by title. Row-level security leaves out the
     * rest, and pages in Trash.
     */
    links: async (ofId: string) =>
      (
        await tx.$queryRaw<
          Array<{ id: string; pageId: string | null; url: string; title: string }>
        >`
        SELECT l."id", l."page_id" AS "pageId", l."url", coalesce(r."title", l."title") AS "title"
        FROM "sales_link" l
        LEFT JOIN "page" p ON p."workspace_id" = l."workspace_id" AND p."id" = l."page_id"
        LEFT JOIN "page_revision" r
          ON r."workspace_id" = p."workspace_id" AND r."page_id" = p."id" AND r."number" = p."revision"
        WHERE l."workspace_id" = ${workspaceId}::uuid AND l.${column} = ${ofId}::uuid
          AND (l."page_id" IS NULL OR r."title" IS NOT NULL)
        ORDER BY lower(coalesce(r."title", l."title")), l."id"`
      ).map(({ id, pageId, url, title }) =>
        pageId === null
          ? { kind: "web" as const, id, url, title }
          : { kind: "page" as const, id, pageId, title },
      ),

    /** What links to a page, by name, without those in Trash. */
    ofPage: (pageId: string) =>
      tx.$queryRaw<Array<Named>>`
        SELECT t."id", t."name" FROM "sales_link" l
        JOIN ${Prisma.raw(`"${kind}"`)} t ON t."workspace_id" = l."workspace_id" AND t."id" = l.${column}
        WHERE l."workspace_id" = ${workspaceId}::uuid AND l."page_id" = ${pageId}::uuid
          AND t."trashed_at" IS NULL
        ORDER BY lower(t."name"), t."id"`,

    addLink: async (ofId: string, { kind: _, ...target }: Target) => {
      await tx.salesLink.createMany({ data: { workspaceId, ...of(ofId), ...target } });
    },

    removeLink: async (ofId: string, id: string) => {
      await tx.salesLink.deleteMany({ where: { workspaceId, ...of(ofId), id } });
    },
  };
}
