import { Prisma } from "@company/db";
import type { Transaction } from "@company/db";
import { namesOf } from "../../database/actors.ts";
import type { Signer } from "../../database/actors.ts";
import { fieldsOf } from "../sales-fields/sales-fields.repository.ts";
import { toCompanyActivity } from "./activity.rules.ts";
import { companyEvent, customersIn, ownersIn } from "./activity.schemas.ts";
import type { CompanyEvent, CompanyRow, CompanyValues } from "./activity.schemas.ts";
import {
  customerNames,
  historyOf,
  idNow,
  lastContactAmong,
  purgeExpired,
  releaseOwned,
  salesLinks,
  trashAlong,
} from "./sales-rows.repository.ts";

interface Named {
  id: string;
  name: string;
}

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
      ) AS "contactCount", (
        SELECT count(*)::int FROM "deal" d
        WHERE d."workspace_id" = c."workspace_id" AND d."company_id" = c."id" AND d."trashed_at" IS NULL
      ) AS "dealCount",
      ${lastContactAmong(Prisma.sql`
        SELECT * FROM "sales_activity" WHERE "workspace_id" = c."workspace_id" AND "company_id" = c."id"
        UNION ALL
        SELECT s.* FROM "deal" d
        JOIN "sales_activity" s ON s."workspace_id" = d."workspace_id" AND s."deal_id" = d."id"
        WHERE d."workspace_id" = c."workspace_id" AND d."company_id" = c."id" AND d."trashed_at" IS NULL
      `)} AS "lastContact",
      ${fieldsOf("company", "c")} AS "fields"
    FROM "company" c LEFT JOIN "user" person ON person."id" = c."owner_id"
    LEFT JOIN "contact" main ON main."workspace_id" = c."workspace_id"
      AND main."id" = c."main_contact_id" AND main."trashed_at" IS NULL
    WHERE c."workspace_id" = ${workspaceId}::uuid AND ${which}
    ORDER BY lower(c."name"), c."id"`;
  return {
    ...salesLinks(tx, workspaceId, "company"),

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
        UNION
        SELECT d."company_id" FROM "issue" i
        JOIN "deal" d ON d."workspace_id" = i."workspace_id" AND d."id" = i."deal_id"
        WHERE i."workspace_id" = ${workspaceId}::uuid AND i."trashed_at" IS NULL
          AND d."trashed_at" IS NULL
      ) ORDER BY lower("name"), "id"`,

    /** Also returns one in Trash. */
    find: async (id: string) => (await rows(Prisma.sql`c."id" = ${id}::uuid`))[0],

    /** Only what names these, also those in Trash. For an issue, which needs no more of its customer. */
    named: (ids: Array<string>) =>
      tx.company.findMany({
        where: { workspaceId, id: { in: ids } },
        select: { id: true, name: true, trashedAt: true },
      }),

    /** As `find`, and also with the ID of one that was merged into it. */
    now: async (id: string) =>
      (await rows(Prisma.sql`c."id" = ${idNow(workspaceId, "company", id)}`))[0],

    /**
     * Whoever has the domain or had it before a merge, also in Trash. One that is about to be purged
     * goes here, so that nobody is told about it. Needs the workspace alone.
     */
    withDomain: async (domain: string) => {
      await purgeExpired(tx, workspaceId);
      return (
        await rows(Prisma.sql`(c."domain" = ${domain} OR c."id" = (
          SELECT "company_id" FROM "former_customer"
          WHERE "workspace_id" = ${workspaceId}::uuid AND "domain" = ${domain}
        ))`)
      )[0];
    },

    /** The last one first. */
    trashed: () =>
      tx.$queryRaw<Array<{ id: string; name: string; trashedAt: Date }>>`
        SELECT "id", "name", "trashed_at" AS "trashedAt" FROM "company"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "trashed_at" IS NOT NULL
        ORDER BY "trashed_at" DESC, "id"`,

    activity: async (companyId: string) => {
      const events = await historyOf(tx, { workspaceId, companyId }, (event) =>
        companyEvent.parse(event),
      );
      const names = {
        person: await namesOf(tx, workspaceId, events.flatMap(ownersIn)),
        customer: await customerNames(tx, workspaceId, events.flatMap(customersIn)),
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
     * Takes along the contacts and deals that are not in Trash yet, or brings back those that it took.
     * Returns their IDs.
     */
    setTrashedAt: async (id: string, trashedAt: Date | null) => {
      await tx.company.updateMany({ where: { workspaceId, id }, data: { trashedAt } });
      return {
        contacts: await trashAlong(tx, workspaceId, "contact", id, trashedAt),
        deals: await trashAlong(tx, workspaceId, "deal", id, trashedAt),
      };
    },

    /** `position` is its number among the news of the company. */
    record: async (
      { id: actorId, runId }: Signer,
      companyId: string,
      event: CompanyEvent,
      position: number | null = null,
    ) => {
      await tx.workEvent.createMany({
        data: { workspaceId, companyId, actorId, runId, position, ...event },
      });
    },

    setLabel: async (companyId: string, labelId: string, isOn: boolean) => {
      const pair = { workspaceId, companyId, labelId };
      await (isOn
        ? tx.companyLabel.createMany({ data: pair })
        : tx.companyLabel.deleteMany({ where: pair }));
    },

    releaseOwner: (userId: string) => releaseOwned(tx, workspaceId, "company", userId),
  };
}
