import { Prisma } from "@company/db";
import type { Transaction } from "@company/db";
import { actorFields, authorOf } from "../../database/actors.ts";
import type { Signer } from "../../database/actors.ts";
import { purgeExpired } from "../customers/sales-rows.repository.ts";
import { saveImport } from "./save-import.repository.ts";
import type { NewImport } from "./save-import.repository.ts";
import type { KnownRow, Subject } from "./subjects.rules.ts";

type Kind = Subject["kind"];

const NONE = Prisma.sql`'{}'::text[]`;
/** The names of those that are not empty. */
const has = (values: Array<[string, Prisma.Sql]>) =>
  Prisma.sql`array_remove(ARRAY[${Prisma.join(
    values.map(([name, isThere]) => Prisma.sql`CASE WHEN ${isThere} THEN ${name}::text END`),
  )}], NULL)`;
const isSet = (names: Record<string, string>) =>
  Object.entries(names).map(([name, column]): [string, Prisma.Sql] => [
    name,
    Prisma.sql`t.${Prisma.raw(`"${column}"`)} IS NOT NULL`,
  ]);

/** The IDs or addresses in this column of another table. */
const listOf = (table: string, column: string, kind: Kind) => Prisma.sql`ARRAY(
  SELECT x.${Prisma.raw(`"${column}"`)}::text FROM ${Prisma.raw(`"${table}"`)} x
  WHERE x."workspace_id" = t."workspace_id" AND x.${Prisma.raw(`"${kind}_id"`)} = t."id"
)`;

/** What was brought in from files, and what tells whether something of a file is there already. */
export function salesImportRecords(tx: Transaction, workspaceId: string) {
  const own = { workspaceId };
  const known = (
    kind: Kind,
    parts: Partial<
      Record<"companyId" | "emails" | "domains" | "labelIds" | "contactIds", Prisma.Sql>
    >,
    values: Array<[string, Prisma.Sql]>,
  ) => tx.$queryRaw<Array<KnownRow>>`
    SELECT t."id", t."name", t."trashed_at" IS NOT NULL AS "isTrashed", ${has(values)} AS "has",
      ${parts.companyId ?? Prisma.sql`NULL`} AS "companyId", ${parts.emails ?? NONE} AS "emails",
      ${parts.domains ?? NONE} AS "domains", ${parts.labelIds ?? NONE} AS "labelIds",
      ${parts.contactIds ?? NONE} AS "contactIds",
      ${listOf("sales_field_value", "field_id", kind)} AS "fieldIds"
    FROM ${Prisma.raw(`"${kind}"`)} t WHERE t."workspace_id" = ${workspaceId}::uuid
    ORDER BY lower(t."name"), t."id"`;

  const selected = {
    id: true,
    kind: true,
    file: true,
    newCount: true,
    knownCount: true,
    leftOutCount: true,
    companyCount: true,
    createdAt: true,
    undoneAt: true,
    actor: { select: actorFields },
  } satisfies Prisma.SalesImportSelect;
  const toRow = ({ actor, ...row }: Prisma.SalesImportGetPayload<{ select: typeof selected }>) => ({
    ...row,
    by: authorOf(actor),
  });

  return {
    /** Also what is in Trash. */
    companies: () =>
      known(
        "company",
        {
          domains: Prisma.sql`array_remove(ARRAY(
            SELECT f."domain" FROM "former_customer" f
            WHERE f."workspace_id" = t."workspace_id" AND f."company_id" = t."id"
          ) || t."domain", NULL)`,
          labelIds: listOf("company_label", "label_id", "company"),
        },
        isSet({ website: "website", domain: "domain", about: "about", ownerId: "owner_id" }),
      ),
    contacts: () =>
      known(
        "contact",
        {
          companyId: Prisma.sql`t."company_id"`,
          emails: listOf("contact_email", "address", "contact"),
        },
        [
          ...isSet({
            role: "role",
            companyId: "company_id",
            phone: "phone",
            link: "link",
            ownerId: "owner_id",
          }),
          ["doNotContact", Prisma.sql`t."do_not_contact"`],
        ],
      ),
    deals: () =>
      known(
        "deal",
        {
          companyId: Prisma.sql`t."company_id"`,
          labelIds: listOf("deal_label", "label_id", "deal"),
          contactIds: listOf("deal_contact", "contact_id", "deal"),
        },
        [
          ...isSet({
            once: "once",
            monthly: "monthly",
            closesOn: "closes_on",
            source: "source",
            sentById: "sent_by_id",
            mainContactId: "main_contact_id",
            ownerId: "owner_id",
          }),
          ["description", Prisma.sql`t."description" <> ''`],
        ],
      ),

    /** Frees what is about to be purged, so that nobody is told about it. Needs the workspace alone. */
    purge: () => purgeExpired(tx, workspaceId),

    find: async (id: string) => {
      const row = await tx.salesImport.findUnique({
        where: { workspaceId_id: { workspaceId, id } },
        select: selected,
      });
      return row && toRow(row);
    },

    /** The last one first. */
    all: async () =>
      (
        await tx.salesImport.findMany({
          where: own,
          select: selected,
          orderBy: { createdAt: "desc" },
        })
      ).map(toRow),

    /** What somebody changed since, by name. Once it is undone, this is what was left. */
    changed: (id: string) =>
      tx.$queryRaw<Array<{ kind: Kind; id: string; name: string }>>`
        SELECT DISTINCT ON (lower(t."name"), t."id") t.* FROM "sales_import_record" r
        JOIN "sales_import" i ON i."workspace_id" = r."workspace_id" AND i."id" = r."import_id"
        CROSS JOIN LATERAL (
          SELECT 'company' AS "kind", "id", "name" FROM "company"
          WHERE "workspace_id" = r."workspace_id" AND "id" = r."company_id"
          UNION ALL
          SELECT 'contact', "id", "name" FROM "contact"
          WHERE "workspace_id" = r."workspace_id" AND "id" = r."contact_id"
          UNION ALL
          SELECT 'deal', "id", "name" FROM "deal"
          WHERE "workspace_id" = r."workspace_id" AND "id" = r."deal_id"
        ) t
        WHERE r."workspace_id" = ${workspaceId}::uuid AND r."import_id" = ${id}::uuid
          AND (i."undone_at" IS NOT NULL OR r."id" IN (SELECT "id" FROM changed_since_import(${id}::uuid)))
        ORDER BY lower(t."name"), t."id"`,

    /** The fields that it made and that are still there, and whether undoing leaves them, or did. */
    fields: (id: string) =>
      tx.$queryRaw<Array<{ id: string; name: string; stays: boolean }>>`
        WITH gone AS MATERIALIZED (
          SELECT coalesce(r."company_id", r."contact_id", r."deal_id") AS "id" FROM "sales_import_record" r
          WHERE r."workspace_id" = ${workspaceId}::uuid AND r."import_id" = ${id}::uuid
            AND r."id" NOT IN (SELECT "id" FROM changed_since_import(${id}::uuid))
        )
        SELECT f."id", f."name", i."undone_at" IS NOT NULL OR f."is_changed" OR EXISTS (
          SELECT 1 FROM "sales_field_value" v
          WHERE v."workspace_id" = f."workspace_id" AND v."field_id" = f."id"
            AND coalesce(v."company_id", v."contact_id", v."deal_id") NOT IN (SELECT "id" FROM gone)
        ) AS "stays"
        FROM "sales_import" i
        JOIN "sales_field" f ON f."workspace_id" = i."workspace_id" AND f."id" = ANY(i."field_ids")
        WHERE i."workspace_id" = ${workspaceId}::uuid AND i."id" = ${id}::uuid
        ORDER BY f."position", f."id"`,

    undo: async (id: string) => {
      await tx.$executeRaw`SELECT undo_sales_import(${id}::uuid)`;
    },

    /** Writes everything of a file at once. Needs the workspace alone. */
    save: (by: Signer, made: NewImport, subjects: Array<Subject>) =>
      saveImport({ tx, workspaceId }, by, made, subjects),
  };
}
