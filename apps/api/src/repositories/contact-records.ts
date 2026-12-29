import { Prisma } from "@company/db";
import type { Transaction } from "@company/db";
import { contactEvent, customersIn, ownersIn, toContactActivity } from "../domain/customer.ts";
import type { ContactEvent, ContactRow, ContactValues } from "../domain/customer.ts";
import { actorFields, authorOf, namesOf, runFields, threadOf } from "./actor-records.ts";
import type { Signer } from "./actor-records.ts";

/** The contacts of one workspace, inside one transaction. Everyone in it sees all of them. */
export function contactRecords(tx: Transaction, workspaceId: string) {
  const rows = (which: Prisma.Sql) => tx.$queryRaw<Array<ContactRow>>`
    SELECT k."id", k."name", k."role", k."company_id" AS "companyId", k."phone", k."link",
      k."do_not_contact" AS "doNotContact", k."trashed_at" AS "trashedAt",
      CASE WHEN c."id" IS NOT NULL
        THEN json_build_object('id', c."id", 'name', c."name") END AS "company",
      coalesce(c."main_contact_id" = k."id", false) AS "isMain",
      CASE WHEN k."owner_id" IS NOT NULL
        THEN json_build_object('userId', k."owner_id", 'name', person."name") END AS "owner", (
        SELECT coalesce(json_agg(e."address" ORDER BY e."created_at", e."address"), '[]')
        FROM "contact_email" e
        WHERE e."workspace_id" = k."workspace_id" AND e."contact_id" = k."id"
      ) AS "emails"
    FROM "contact" k LEFT JOIN "user" person ON person."id" = k."owner_id"
    LEFT JOIN "company" c ON c."workspace_id" = k."workspace_id" AND c."id" = k."company_id"
      AND c."trashed_at" IS NULL
    WHERE k."workspace_id" = ${workspaceId}::uuid AND ${which}
    ORDER BY lower(k."name"), k."id"`;
  const addEmail = async (contactId: string, address: string, createdAt?: Date) => {
    await tx.contactEmail.createMany({
      data: { workspaceId, contactId, address, ...(createdAt && { createdAt }) },
    });
  };
  return {
    live: () => rows(Prisma.sql`k."trashed_at" IS NULL`),

    /** Also returns one in Trash. */
    find: async (id: string) => (await rows(Prisma.sql`k."id" = ${id}::uuid`))[0],

    /** Of a company that is not in Trash, by name. */
    ofCompany: (companyId: string) =>
      rows(Prisma.sql`k."company_id" = ${companyId}::uuid AND k."trashed_at" IS NULL`),

    /** Whoever has one of the addresses, also in Trash, as `withDomain` for a company. */
    withEmail: async (addresses: Array<string>) => {
      await tx.$executeRaw`SELECT purge_expired_customers(${workspaceId}::uuid)`;
      return (
        await rows(Prisma.sql`k."id" IN (
          SELECT e."contact_id" FROM "contact_email" e
          WHERE e."workspace_id" = ${workspaceId}::uuid AND e."address" = ANY(${addresses})
        )`)
      )[0];
    },

    /** The last one first. `withCompany` is what took it along. */
    trashed: () =>
      tx.$queryRaw<
        Array<{
          id: string;
          name: string;
          trashedAt: Date;
          withCompany: { id: string; name: string } | null;
        }>
      >`
        SELECT k."id", k."name", k."trashed_at" AS "trashedAt", CASE WHEN k."trashed_with_company"
          THEN json_build_object('id', c."id", 'name', c."name") END AS "withCompany"
        FROM "contact" k
        LEFT JOIN "company" c ON c."workspace_id" = k."workspace_id" AND c."id" = k."company_id"
        WHERE k."workspace_id" = ${workspaceId}::uuid AND k."trashed_at" IS NOT NULL
        ORDER BY k."trashed_at" DESC, lower(k."name"), k."id"`,

    activity: async (contactId: string) => {
      const events = (
        await tx.workEvent.findMany({
          where: { workspaceId, contactId },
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
        ...contactEvent.parse({ kind, detail }),
        by: authorOf(actor),
        at: createdAt.toISOString(),
        thread: threadOf(run),
      }));
      const companies = await tx.company.findMany({
        where: { workspaceId, id: { in: events.flatMap(customersIn) } },
        select: { id: true, name: true },
      });
      const names = {
        person: await namesOf(tx, workspaceId, events.flatMap(ownersIn)),
        customer: (id: string) => companies.find((company) => company.id === id)?.name ?? null,
      };
      return events.map((event) => toContactActivity(event, names));
    },

    /** Returns false when the ID is taken, also by one that is about to be purged. */
    create: async (contact: { id: string } & ContactValues) => {
      const { count } = await tx.contact.createMany({
        data: { workspaceId, ...contact },
        skipDuplicates: true,
      });
      return count === 1;
    },

    change: async (id: string, values: Partial<ContactValues>) => {
      await tx.contact.updateMany({ where: { workspaceId, id }, data: values });
    },

    addEmail,

    /** Another one takes the place of the old one. */
    replaceEmail: async (contactId: string, from: string, to: string | null) => {
      const { createdAt } = await tx.contactEmail.delete({
        where: { workspaceId_address: { workspaceId, address: from }, contactId },
        select: { createdAt: true },
      });
      if (to !== null) {
        await addEmail(contactId, to, createdAt);
      }
    },

    /** On its own, so its company no longer brings it back. */
    setTrashedAt: async (id: string, trashedAt: Date | null) => {
      await tx.contact.updateMany({
        where: { workspaceId, id },
        data: { trashedAt, trashedWithCompany: false },
      });
    },

    /** For good, with its addresses and its history. */
    remove: async (id: string) => {
      await tx.contact.deleteMany({ where: { workspaceId, id } });
    },

    record: async ({ id: actorId, runId }: Signer, contactId: string, event: ContactEvent) => {
      await tx.workEvent.createMany({ data: { workspaceId, contactId, actorId, runId, ...event } });
    },

    /** For someone who leaves. Their contacts lose their owner, also in Trash, and say so. */
    releaseOwner: async (userId: string) => {
      const detail = JSON.stringify({ userId });
      await tx.$executeRaw`
        WITH cleared AS (
          UPDATE "contact" SET "owner_id" = NULL
          WHERE "workspace_id" = ${workspaceId}::uuid AND "owner_id" = ${userId}::uuid
          RETURNING "id"
        )
        INSERT INTO "work_event" ("workspace_id", "contact_id", "actor_id", "kind", "detail")
        SELECT ${workspaceId}::uuid, "id", scope_actor(), 'owner_left', ${detail}::jsonb FROM cleared`;
    },
  };
}
