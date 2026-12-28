import { Prisma } from "@company/db";
import type { Transaction } from "@company/db";
import { companyEvent, customersIn, ownersIn, toCompanyActivity } from "../domain/customer.ts";
import type { CompanyEvent, CompanyRow, CompanyValues } from "../domain/customer.ts";
import { actorFields, authorOf, namesOf, runFields, threadOf } from "./actor-records.ts";
import type { Signer } from "./actor-records.ts";

interface Named {
  id: string;
  name: string;
}

type Target = { kind: "page"; pageId: string } | { kind: "web"; url: string; title: string };

/** The companies of one workspace, inside one transaction. Everyone in it sees all of them. */
export function companyRecords(tx: Transaction, workspaceId: string) {
  const rows = (which: Prisma.Sql) => tx.$queryRaw<Array<CompanyRow>>`
    SELECT c."id", c."name", c."website", c."domain", c."about",
      c."relationship"::text AS "relationship", c."trashed_at" AS "trashedAt",
      CASE WHEN c."owner_id" IS NOT NULL
        THEN json_build_object('userId', c."owner_id", 'name', person."name") END AS "owner",
      CASE WHEN main."id" IS NOT NULL
        THEN json_build_object('id', main."id", 'name', main."name") END AS "mainContact", (
        SELECT coalesce(json_agg(
          json_build_object('id', l."id", 'name', l."name") ORDER BY lower(l."name"), l."id"
        ), '[]') FROM "company_label" cl
        JOIN "label" l ON l."workspace_id" = cl."workspace_id" AND l."id" = cl."label_id"
        WHERE cl."workspace_id" = c."workspace_id" AND cl."company_id" = c."id"
      ) AS "labels", (
        SELECT count(*)::int FROM "contact" k
        WHERE k."workspace_id" = c."workspace_id" AND k."company_id" = c."id" AND k."trashed_at" IS NULL
      ) AS "contactCount"
    FROM "company" c LEFT JOIN "user" person ON person."id" = c."owner_id"
    LEFT JOIN "contact" main ON main."workspace_id" = c."workspace_id"
      AND main."id" = c."main_contact_id" AND main."trashed_at" IS NULL
    WHERE c."workspace_id" = ${workspaceId}::uuid AND ${which}
    ORDER BY lower(c."name"), c."id"`;
  return {
    live: () => rows(Prisma.sql`c."trashed_at" IS NULL`),

    /** Those that a project or an issue has as customer, by name, without those in Trash. */
    ofWork: () => tx.$queryRaw<Array<Named>>`
      SELECT "id", "name" FROM "company"
      WHERE "workspace_id" = ${workspaceId}::uuid AND "trashed_at" IS NULL AND "id" IN (
        SELECT "company_id" FROM "project"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "trashed_at" IS NULL
        UNION
        SELECT "company_id" FROM "issue"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "trashed_at" IS NULL
      ) ORDER BY lower("name"), "id"`,

    /** Also returns one in Trash. */
    find: async (id: string) => (await rows(Prisma.sql`c."id" = ${id}::uuid`))[0],

    /**
     * Whoever has the domain, also in Trash. One that is about to be purged goes here, so that nobody
     * is told about it. Needs the workspace alone.
     */
    withDomain: async (domain: string) => {
      await tx.$executeRaw`SELECT purge_expired_customers(${workspaceId}::uuid)`;
      return (await rows(Prisma.sql`c."domain" = ${domain}`))[0];
    },

    /** The last one first. */
    trashed: () =>
      tx.$queryRaw<Array<Named & { trashedAt: Date }>>`
        SELECT "id", "name", "trashed_at" AS "trashedAt" FROM "company"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "trashed_at" IS NOT NULL
        ORDER BY "trashed_at" DESC, "id"`,

    /**
     * What it links to and the acting person can open, by title. Row-level security leaves out the
     * rest, and pages in Trash.
     */
    links: async (id: string) =>
      (
        await tx.$queryRaw<
          Array<{ id: string; pageId: string | null; url: string; title: string }>
        >`
        SELECT l."id", l."page_id" AS "pageId", l."url", coalesce(r."title", l."title") AS "title"
        FROM "sales_link" l
        LEFT JOIN "page" p ON p."workspace_id" = l."workspace_id" AND p."id" = l."page_id"
        LEFT JOIN "page_revision" r
          ON r."workspace_id" = p."workspace_id" AND r."page_id" = p."id" AND r."number" = p."revision"
        WHERE l."workspace_id" = ${workspaceId}::uuid AND l."company_id" = ${id}::uuid
          AND (l."page_id" IS NULL OR r."title" IS NOT NULL)
        ORDER BY lower(coalesce(r."title", l."title")), l."id"`
      ).map(({ id: linkId, pageId, url, title }) =>
        pageId === null
          ? { kind: "web" as const, id: linkId, url, title }
          : { kind: "page" as const, id: linkId, pageId, title },
      ),

    /** What links to a page, by name, without those in Trash. */
    ofPage: (pageId: string) =>
      tx.$queryRaw<Array<Named>>`
        SELECT c."id", c."name" FROM "sales_link" l
        JOIN "company" c ON c."workspace_id" = l."workspace_id" AND c."id" = l."company_id"
        WHERE l."workspace_id" = ${workspaceId}::uuid AND l."page_id" = ${pageId}::uuid
          AND c."trashed_at" IS NULL
        ORDER BY lower(c."name"), c."id"`,

    activity: async (companyId: string) => {
      const events = (
        await tx.workEvent.findMany({
          where: { workspaceId, companyId },
          select: {
            kind: true,
            detail: true,
            createdAt: true,
            actor: { select: actorFields },
            run: { select: runFields },
          },
          orderBy: { createdAt: "asc" },
        })
      ).map(({ kind, detail, createdAt, actor, run }) => ({
        ...companyEvent.parse({ kind, detail }),
        by: authorOf(actor),
        at: createdAt.toISOString(),
        thread: threadOf(run),
      }));
      const contacts = await tx.contact.findMany({
        where: { workspaceId, id: { in: events.flatMap(customersIn) } },
        select: { id: true, name: true },
      });
      const names = {
        person: await namesOf(tx, workspaceId, events.flatMap(ownersIn)),
        customer: (id: string) => contacts.find((contact) => contact.id === id)?.name ?? null,
      };
      return events.map((event) => toCompanyActivity(event, names));
    },

    /** Returns false when the ID is taken, also by one that is about to be purged. */
    create: async (company: { id: string } & CompanyValues) => {
      const { count } = await tx.company.createMany({
        data: { workspaceId, ...company },
        skipDuplicates: true,
      });
      return count === 1;
    },

    change: async (id: string, values: Partial<CompanyValues>) => {
      await tx.company.updateMany({ where: { workspaceId, id }, data: values });
    },

    /**
     * Takes along the contacts that are not in Trash yet, or brings back those that it took. Returns
     * their IDs.
     */
    setTrashedAt: async (id: string, trashedAt: Date | null) => {
      await tx.company.updateMany({ where: { workspaceId, id }, data: { trashedAt } });
      const contacts = await tx.$queryRaw<Array<{ id: string }>>`
        UPDATE "contact" SET "trashed_at" = ${trashedAt}, "trashed_with_company" = ${trashedAt !== null}
        WHERE "workspace_id" = ${workspaceId}::uuid AND "company_id" = ${id}::uuid
          AND ${trashedAt ? Prisma.sql`"trashed_at" IS NULL` : Prisma.sql`"trashed_with_company"`}
        RETURNING "id"`;
      return contacts.map((contact) => contact.id);
    },

    record: async ({ id: actorId, runId }: Signer, companyId: string, event: CompanyEvent) => {
      await tx.workEvent.createMany({ data: { workspaceId, companyId, actorId, runId, ...event } });
    },

    setLabel: async (companyId: string, labelId: string, isOn: boolean) => {
      const pair = { workspaceId, companyId, labelId };
      await (isOn
        ? tx.companyLabel.createMany({ data: pair })
        : tx.companyLabel.deleteMany({ where: pair }));
    },

    addLink: async (companyId: string, { kind: _, ...target }: Target) => {
      await tx.salesLink.createMany({ data: { workspaceId, companyId, ...target } });
    },

    removeLink: async (companyId: string, id: string) => {
      await tx.salesLink.deleteMany({ where: { workspaceId, companyId, id } });
    },

    /** For someone who leaves. Their companies lose their owner, also in Trash, and say so. */
    releaseOwner: async (userId: string) => {
      const detail = JSON.stringify({ userId });
      await tx.$executeRaw`
        WITH cleared AS (
          UPDATE "company" SET "owner_id" = NULL
          WHERE "workspace_id" = ${workspaceId}::uuid AND "owner_id" = ${userId}::uuid
          RETURNING "id"
        )
        INSERT INTO "work_event" ("workspace_id", "company_id", "actor_id", "kind", "detail")
        SELECT ${workspaceId}::uuid, "id", scope_actor(), 'owner_left', ${detail}::jsonb FROM cleared`;
    },
  };
}
