import { Prisma } from "@company/db";
import type { Transaction } from "@company/db";
import { actorFields, authorOf } from "../../database/actors.ts";
import type { Signer } from "../../database/actors.ts";
import { purgeExpired } from "../customers/sales-rows.repository.ts";
import type { KnownRow, Subject } from "./sales-import.rules.ts";

type Kind = Subject["kind"];

const json = (rows: Array<unknown>) => Prisma.sql`${JSON.stringify(rows)}::jsonb`;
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

    /**
     * Writes everything of a file at once. Each gets one event and no news. The import comes after
     * the events, because every later one is a change since. Needs the workspace alone.
     */
    save: async (
      { id: actorId, runId }: Signer,
      {
        id,
        today,
        ...counts
      }: { today: string } & Pick<
        Prisma.SalesImportCreateManyInput,
        | "id"
        | "kind"
        | "file"
        | "newCount"
        | "knownCount"
        | "leftOutCount"
        | "companyCount"
        | "fieldIds"
      >,
      subjects: Array<Subject>,
    ) => {
      // PostgreSQL does not know yet how much this adds. It would compare every contact with every company.
      await tx.$executeRaw`SET LOCAL enable_nestloop = off`;
      const byKind = Map.groupBy(subjects, ({ kind }) => kind);
      const of = (kind: Kind) =>
        json(
          (byKind.get(kind) ?? []).map(({ adds, ...subject }) => ({
            id: subject.id,
            isNew: subject.isNew,
            name: subject.name,
            relationship: subject.relationship ?? "prospect",
            stageId: subject.stageId,
            ofCompany: subject.companyId,
            ...adds.values,
          })),
        );
      await tx.$executeRaw`
        INSERT INTO "company" ("workspace_id", "id", "name", "website", "domain", "about", "relationship", "owner_id")
        SELECT ${workspaceId}::uuid, "id", "name", "website", "domain", "about", "relationship", "ownerId"
        FROM jsonb_to_recordset(${of("company")}) AS t ("id" uuid, "isNew" boolean, "name" text, "website" text,
          "domain" text, "about" text, "relationship" "relationship", "ownerId" uuid)
        WHERE "isNew"`;
      await tx.$executeRaw`
        UPDATE "company" c SET "website" = coalesce(c."website", t."website"),
          "domain" = coalesce(c."domain", t."domain"), "about" = coalesce(c."about", t."about"),
          "owner_id" = coalesce(c."owner_id", t."ownerId")
        FROM jsonb_to_recordset(${of("company")}) AS t ("id" uuid, "isNew" boolean, "website" text, "domain" text,
          "about" text, "ownerId" uuid)
        WHERE NOT t."isNew" AND c."workspace_id" = ${workspaceId}::uuid AND c."id" = t."id"`;
      await tx.$executeRaw`
        INSERT INTO "contact" ("workspace_id", "id", "name", "role", "company_id", "phone", "link", "owner_id", "do_not_contact")
        SELECT ${workspaceId}::uuid, "id", "name", "role", "companyId", "phone", "link", "ownerId",
          coalesce("doNotContact", false)
        FROM jsonb_to_recordset(${of("contact")}) AS t ("id" uuid, "isNew" boolean, "name" text, "role" text,
          "companyId" uuid, "phone" text, "link" text, "ownerId" uuid, "doNotContact" boolean)
        WHERE "isNew"`;
      await tx.$executeRaw`
        UPDATE "contact" c SET "role" = coalesce(c."role", t."role"),
          "company_id" = coalesce(c."company_id", t."companyId"), "phone" = coalesce(c."phone", t."phone"),
          "link" = coalesce(c."link", t."link"), "owner_id" = coalesce(c."owner_id", t."ownerId"),
          "do_not_contact" = c."do_not_contact" OR coalesce(t."doNotContact", false)
        FROM jsonb_to_recordset(${of("contact")}) AS t ("id" uuid, "isNew" boolean, "role" text, "companyId" uuid,
          "phone" text, "link" text, "ownerId" uuid, "doNotContact" boolean)
        WHERE NOT t."isNew" AND c."workspace_id" = ${workspaceId}::uuid AND c."id" = t."id"`;
      // The first address of the file stays the first.
      await tx.$executeRaw`
        INSERT INTO "contact_email" ("workspace_id", "contact_id", "address", "created_at")
        SELECT ${workspaceId}::uuid, "id", "address", clock_timestamp() + "place" * interval '1 microsecond'
        FROM jsonb_to_recordset(${json(
          subjects.flatMap((it) =>
            [...it.adds.emails].map((address, place) => ({ id: it.id, address, place })),
          ),
        )}) AS t ("id" uuid, "address" text, "place" int)`;
      await tx.$executeRaw`
        INSERT INTO "deal" ("workspace_id", "id", "name", "description", "company_id", "stage_id", "owner_id",
          "once", "monthly", "closes_on", "source", "sent_by_id", "added_on")
        SELECT ${workspaceId}::uuid, "id", "name", coalesce("description", ''), "ofCompany", "stageId", "ownerId",
          "once", "monthly", "closesOn", "source", "sentById", ${today}::date
        FROM jsonb_to_recordset(${of("deal")}) AS t ("id" uuid, "isNew" boolean, "name" text, "description" text,
          "ofCompany" uuid, "stageId" uuid, "ownerId" uuid, "once" bigint, "monthly" bigint, "closesOn" date,
          "source" "deal_source", "sentById" uuid)
        WHERE "isNew"`;
      const partsOf = (kind: Kind, part: "labelIds" | "contactIds") =>
        json(
          subjects
            .filter((it) => it.kind === kind)
            .flatMap((it) => [...it.adds[part]].map((part_id) => ({ id: it.id, part: part_id }))),
        );
      for (const kind of ["company", "deal"] as const) {
        await tx.$executeRaw`
          INSERT INTO ${Prisma.raw(`"${kind}_label"`)} ("workspace_id", ${Prisma.raw(`"${kind}_id"`)}, "label_id")
          SELECT ${workspaceId}::uuid, "id", "part"
          FROM jsonb_to_recordset(${partsOf(kind, "labelIds")}) AS t ("id" uuid, "part" uuid)`;
      }
      await tx.$executeRaw`
        INSERT INTO "deal_contact" ("workspace_id", "deal_id", "contact_id")
        SELECT ${workspaceId}::uuid, "id", "part"
        FROM jsonb_to_recordset(${partsOf("deal", "contactIds")}) AS t ("id" uuid, "part" uuid)`;
      await tx.$executeRaw`
        UPDATE "deal" d SET "main_contact_id" = coalesce(d."main_contact_id", t."mainContactId"),
          "description" = CASE WHEN d."description" = '' THEN coalesce(t."description", '') ELSE d."description" END,
          "owner_id" = coalesce(d."owner_id", t."ownerId"), "once" = coalesce(d."once", t."once"),
          "monthly" = coalesce(d."monthly", t."monthly"), "closes_on" = coalesce(d."closes_on", t."closesOn"),
          "source" = coalesce(d."source", t."source"), "sent_by_id" = coalesce(d."sent_by_id", t."sentById")
        FROM jsonb_to_recordset(${of("deal")}) AS t ("id" uuid, "isNew" boolean, "mainContactId" uuid,
          "description" text, "ownerId" uuid, "once" bigint, "monthly" bigint, "closesOn" date,
          "source" "deal_source", "sentById" uuid)
        WHERE d."workspace_id" = ${workspaceId}::uuid AND d."id" = t."id"
          AND (NOT t."isNew" OR t."mainContactId" IS NOT NULL)`;
      await tx.$executeRaw`
        INSERT INTO "sales_field_value" ("workspace_id", "field_id", "company_id", "contact_id", "deal_id",
          "text", "number", "day", "choice_id")
        SELECT ${workspaceId}::uuid, f."id", CASE WHEN f."kind" = 'company' THEN t."id" END,
          CASE WHEN f."kind" = 'contact' THEN t."id" END, CASE WHEN f."kind" = 'deal' THEN t."id" END,
          CASE WHEN f."type" = 'text' THEN t."value" END, CASE WHEN f."type" = 'number' THEN t."value"::float8 END,
          CASE WHEN f."type" = 'date' THEN t."value"::date END, CASE WHEN f."type" = 'choice' THEN t."value"::uuid END
        FROM jsonb_to_recordset(${json(
          subjects.flatMap((it) =>
            [...it.adds.fields].map(([fieldId, value]) => ({ id: it.id, fieldId, value })),
          ),
        )}) AS t ("id" uuid, "fieldId" uuid, "value" text)
        JOIN "sales_field" f ON f."workspace_id" = ${workspaceId}::uuid AND f."id" = t."fieldId"`;

      const records = json(
        subjects.map(({ kind, id: ofId, isNew, adds }) => ({
          [`${kind}Id`]: ofId,
          isNew,
          filled: isNew
            ? {}
            : {
                values: Object.keys(adds.values),
                emails: [...adds.emails],
                labelIds: [...adds.labelIds],
                contactIds: [...adds.contactIds],
                fieldIds: [...adds.fields.keys()],
              },
        })),
      );
      const rows = Prisma.sql`jsonb_to_recordset(${records}) AS t ("companyId" uuid, "contactId" uuid,
        "dealId" uuid, "isNew" boolean, "filled" jsonb)`;
      await tx.$executeRaw`
        INSERT INTO "work_event" ("workspace_id", "company_id", "contact_id", "deal_id", "actor_id", "run_id", "kind", "detail")
        SELECT ${workspaceId}::uuid, "companyId", "contactId", "dealId", ${actorId}::uuid, ${runId}::uuid, 'imported',
          ${JSON.stringify({ importId: id, file: counts.file })}::jsonb
        FROM ${rows}`;
      await tx.salesImport.createMany({ data: { ...own, id, actorId, ...counts } });
      await tx.$executeRaw`
        INSERT INTO "sales_import_record" ("workspace_id", "import_id", "company_id", "contact_id", "deal_id", "is_new", "filled")
        SELECT ${workspaceId}::uuid, ${id}::uuid, "companyId", "contactId", "dealId", "isNew", "filled" FROM ${rows}`;
      await tx.$executeRaw`SELECT count_sales()`;
    },
  };
}
