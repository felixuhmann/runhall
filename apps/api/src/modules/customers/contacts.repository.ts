import { Prisma } from "@company/db";
import type { Transaction } from "@company/db";
import { namesOf } from "../../database/actors.ts";
import type { Signer } from "../../database/actors.ts";
import { fieldsOf } from "../sales-fields/sales-fields.repository.ts";
import { toContactActivity } from "./activity.rules.ts";
import { contactEvent, customersIn, ownersIn } from "./activity.schemas.ts";
import type { ContactEvent, ContactRow, ContactValues } from "./activity.schemas.ts";
import {
  customerNames,
  historyOf,
  idNow,
  lastContactAmong,
  purgeExpired,
  releaseOwned,
  trashedOf,
} from "./sales-rows.repository.ts";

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
      ) AS "emails",
      ${lastContactAmong(Prisma.sql`
        SELECT s.* FROM "sales_activity_contact" sc
        JOIN "sales_activity" s ON s."workspace_id" = sc."workspace_id" AND s."id" = sc."activity_id"
        LEFT JOIN "deal" d ON d."workspace_id" = s."workspace_id" AND d."id" = s."deal_id"
        LEFT JOIN "company" o ON o."workspace_id" = s."workspace_id" AND o."id" = s."company_id"
        WHERE sc."workspace_id" = k."workspace_id" AND sc."contact_id" = k."id"
          AND d."trashed_at" IS NULL AND o."trashed_at" IS NULL
      `)} AS "lastContact",
      ${fieldsOf("contact", "k")} AS "fields"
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

    /** As `find`, and also with the ID of one that was merged into it. */
    now: async (id: string) =>
      (await rows(Prisma.sql`k."id" = ${idNow(workspaceId, "contact", id)}`))[0],

    /** Of a company that is not in Trash, by name. */
    ofCompany: (companyId: string) =>
      rows(Prisma.sql`k."company_id" = ${companyId}::uuid AND k."trashed_at" IS NULL`),

    /** Whoever takes part in a deal, by name, without those in Trash. */
    ofDeal: (dealId: string) =>
      rows(Prisma.sql`k."trashed_at" IS NULL AND k."id" IN (
        SELECT dc."contact_id" FROM "deal_contact" dc
        WHERE dc."workspace_id" = ${workspaceId}::uuid AND dc."deal_id" = ${dealId}::uuid
      )`),

    /** Whoever has one of the addresses, also in Trash, as `withDomain` for a company. */
    withEmail: async (addresses: Array<string>) => {
      await purgeExpired(tx, workspaceId);
      return (
        await rows(Prisma.sql`k."id" IN (
          SELECT e."contact_id" FROM "contact_email" e
          WHERE e."workspace_id" = ${workspaceId}::uuid AND e."address" = ANY(${addresses})
        )`)
      )[0];
    },

    trashed: () => trashedOf(tx, workspaceId, "contact"),

    activity: async (contactId: string) => {
      const events = await historyOf(tx, { workspaceId, contactId }, (event) =>
        contactEvent.parse(event),
      );
      const names = {
        person: await namesOf(tx, workspaceId, events.flatMap(ownersIn)),
        customer: await customerNames(tx, workspaceId, events.flatMap(customersIn)),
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

    releaseOwner: (userId: string) => releaseOwned(tx, workspaceId, "contact", userId),
  };
}
