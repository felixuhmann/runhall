import { Prisma } from "@company/db";
import type { Transaction } from "@company/db";
import type { Signer } from "../../database/actors.ts";
import type { Subject } from "./subjects.rules.ts";

type Kind = Subject["kind"];
interface Into {
  tx: Transaction;
  workspaceId: string;
}
export type NewImport = { today: string } & Pick<
  Prisma.SalesImportCreateManyInput,
  "id" | "kind" | "file" | "newCount" | "knownCount" | "leftOutCount" | "companyCount" | "fieldIds"
>;

const json = (rows: Array<unknown>) => Prisma.sql`${JSON.stringify(rows)}::jsonb`;
/** Those of one kind, with the values that each gets. */
const rowsOf = (subjects: Array<Subject>, kind: Kind) =>
  json(
    subjects.flatMap(({ kind: of, adds, ...subject }) =>
      of === kind
        ? {
            id: subject.id,
            isNew: subject.isNew,
            name: subject.name,
            relationship: subject.relationship ?? "prospect",
            stageId: subject.stageId,
            ofCompany: subject.companyId,
            ...adds.values,
          }
        : [],
    ),
  );
const partsOf = (subjects: Array<Subject>, kind: Kind, part: "labelIds" | "contactIds") =>
  json(
    subjects
      .filter((it) => it.kind === kind)
      .flatMap((it) => [...it.adds[part]].map((part_id) => ({ id: it.id, part: part_id }))),
  );

async function saveCompanies({ tx, workspaceId }: Into, companies: Prisma.Sql) {
  await tx.$executeRaw`
    INSERT INTO "company" ("workspace_id", "id", "name", "website", "domain", "about", "relationship", "owner_id")
    SELECT ${workspaceId}::uuid, "id", "name", "website", "domain", "about", "relationship", "ownerId"
    FROM jsonb_to_recordset(${companies}) AS t ("id" uuid, "isNew" boolean, "name" text, "website" text,
      "domain" text, "about" text, "relationship" "relationship", "ownerId" uuid)
    WHERE "isNew"`;
  await tx.$executeRaw`
    UPDATE "company" c SET "website" = coalesce(c."website", t."website"),
      "domain" = coalesce(c."domain", t."domain"), "about" = coalesce(c."about", t."about"),
      "owner_id" = coalesce(c."owner_id", t."ownerId")
    FROM jsonb_to_recordset(${companies}) AS t ("id" uuid, "isNew" boolean, "website" text, "domain" text,
      "about" text, "ownerId" uuid)
    WHERE NOT t."isNew" AND c."workspace_id" = ${workspaceId}::uuid AND c."id" = t."id"`;
}

async function saveContacts({ tx, workspaceId }: Into, contacts: Prisma.Sql) {
  await tx.$executeRaw`
    INSERT INTO "contact" ("workspace_id", "id", "name", "role", "company_id", "phone", "link", "owner_id", "do_not_contact")
    SELECT ${workspaceId}::uuid, "id", "name", "role", "companyId", "phone", "link", "ownerId",
      coalesce("doNotContact", false)
    FROM jsonb_to_recordset(${contacts}) AS t ("id" uuid, "isNew" boolean, "name" text, "role" text,
      "companyId" uuid, "phone" text, "link" text, "ownerId" uuid, "doNotContact" boolean)
    WHERE "isNew"`;
  await tx.$executeRaw`
    UPDATE "contact" c SET "role" = coalesce(c."role", t."role"),
      "company_id" = coalesce(c."company_id", t."companyId"), "phone" = coalesce(c."phone", t."phone"),
      "link" = coalesce(c."link", t."link"), "owner_id" = coalesce(c."owner_id", t."ownerId"),
      "do_not_contact" = c."do_not_contact" OR coalesce(t."doNotContact", false)
    FROM jsonb_to_recordset(${contacts}) AS t ("id" uuid, "isNew" boolean, "role" text, "companyId" uuid,
      "phone" text, "link" text, "ownerId" uuid, "doNotContact" boolean)
    WHERE NOT t."isNew" AND c."workspace_id" = ${workspaceId}::uuid AND c."id" = t."id"`;
}

async function addEmails({ tx, workspaceId }: Into, subjects: Array<Subject>) {
  // The first address of the file stays the first.
  await tx.$executeRaw`
    INSERT INTO "contact_email" ("workspace_id", "contact_id", "address", "created_at")
    SELECT ${workspaceId}::uuid, "id", "address", clock_timestamp() + "place" * interval '1 microsecond'
    FROM jsonb_to_recordset(${json(
      subjects.flatMap((it) =>
        [...it.adds.emails].map((address, place) => ({ id: it.id, address, place })),
      ),
    )}) AS t ("id" uuid, "address" text, "place" int)`;
}

async function addDeals({ tx, workspaceId }: Into, deals: Prisma.Sql, today: string) {
  await tx.$executeRaw`
    INSERT INTO "deal" ("workspace_id", "id", "name", "description", "company_id", "stage_id", "owner_id",
      "once", "monthly", "closes_on", "source", "sent_by_id", "added_on")
    SELECT ${workspaceId}::uuid, "id", "name", coalesce("description", ''), "ofCompany", "stageId", "ownerId",
      "once", "monthly", "closesOn", "source", "sentById", ${today}::date
    FROM jsonb_to_recordset(${deals}) AS t ("id" uuid, "isNew" boolean, "name" text, "description" text,
      "ofCompany" uuid, "stageId" uuid, "ownerId" uuid, "once" bigint, "monthly" bigint, "closesOn" date,
      "source" "deal_source", "sentById" uuid)
    WHERE "isNew"`;
}

async function addLabels({ tx, workspaceId }: Into, subjects: Array<Subject>) {
  for (const kind of ["company", "deal"] as const) {
    await tx.$executeRaw`
      INSERT INTO ${Prisma.raw(`"${kind}_label"`)} ("workspace_id", ${Prisma.raw(`"${kind}_id"`)}, "label_id")
      SELECT ${workspaceId}::uuid, "id", "part"
      FROM jsonb_to_recordset(${partsOf(subjects, kind, "labelIds")}) AS t ("id" uuid, "part" uuid)`;
  }
}

async function addDealContacts({ tx, workspaceId }: Into, subjects: Array<Subject>) {
  await tx.$executeRaw`
    INSERT INTO "deal_contact" ("workspace_id", "deal_id", "contact_id")
    SELECT ${workspaceId}::uuid, "id", "part"
    FROM jsonb_to_recordset(${partsOf(subjects, "deal", "contactIds")}) AS t ("id" uuid, "part" uuid)`;
}

/** Also the main contact of the new ones, who has to be a contact of the deal first. */
async function fillDeals({ tx, workspaceId }: Into, deals: Prisma.Sql) {
  await tx.$executeRaw`
    UPDATE "deal" d SET "main_contact_id" = coalesce(d."main_contact_id", t."mainContactId"),
      "description" = CASE WHEN d."description" = '' THEN coalesce(t."description", '') ELSE d."description" END,
      "owner_id" = coalesce(d."owner_id", t."ownerId"), "once" = coalesce(d."once", t."once"),
      "monthly" = coalesce(d."monthly", t."monthly"), "closes_on" = coalesce(d."closes_on", t."closesOn"),
      "source" = coalesce(d."source", t."source"), "sent_by_id" = coalesce(d."sent_by_id", t."sentById")
    FROM jsonb_to_recordset(${deals}) AS t ("id" uuid, "isNew" boolean, "mainContactId" uuid,
      "description" text, "ownerId" uuid, "once" bigint, "monthly" bigint, "closesOn" date,
      "source" "deal_source", "sentById" uuid)
    WHERE d."workspace_id" = ${workspaceId}::uuid AND d."id" = t."id"
      AND (NOT t."isNew" OR t."mainContactId" IS NOT NULL)`;
}

async function addFieldValues({ tx, workspaceId }: Into, subjects: Array<Subject>) {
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
}

/** The event of each, the import, and what it did to each. */
async function addHistory(
  { tx, workspaceId }: Into,
  { id: actorId, runId }: Signer,
  { id, ...counts }: Omit<NewImport, "today">,
  subjects: Array<Subject>,
) {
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
  await tx.salesImport.createMany({ data: { workspaceId, id, actorId, ...counts } });
  await tx.$executeRaw`
    INSERT INTO "sales_import_record" ("workspace_id", "import_id", "company_id", "contact_id", "deal_id", "is_new", "filled")
    SELECT ${workspaceId}::uuid, ${id}::uuid, "companyId", "contactId", "dealId", "isNew", "filled" FROM ${rows}`;
}

/**
 * Writes everything of a file at once. Each gets one event and no news. The import comes after
 * the events, because every later one is a change since. Needs the workspace alone.
 */
export async function saveImport(
  into: Into,
  by: Signer,
  { today, ...made }: NewImport,
  subjects: Array<Subject>,
) {
  const { tx } = into;
  // PostgreSQL does not know yet how much this adds. It would compare every contact with every company.
  await tx.$executeRaw`SET LOCAL enable_nestloop = off`;
  const deals = rowsOf(subjects, "deal");
  await saveCompanies(into, rowsOf(subjects, "company"));
  await saveContacts(into, rowsOf(subjects, "contact"));
  await addEmails(into, subjects);
  await addDeals(into, deals, today);
  await addLabels(into, subjects);
  await addDealContacts(into, subjects);
  await fillDeals(into, deals);
  await addFieldValues(into, subjects);
  await addHistory(into, by, made, subjects);
  await tx.$executeRaw`SELECT count_sales()`;
}
