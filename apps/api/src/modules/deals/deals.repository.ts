import { Prisma } from "@company/db";
import type { Transaction } from "@company/db";
import type { DealChoice, ProjectDeal } from "@company/shared";
import { namesOf } from "../../database/actors.ts";
import type { Signer } from "../../database/actors.ts";
import { ownersIn } from "../customers/activity.schemas.ts";
import {
  customerNames,
  historyOf,
  lastContactAmong,
  releaseOwned,
  salesLinks,
  trashedOf,
} from "../customers/sales-rows.repository.ts";
import { fieldsOf } from "../sales-fields/sales-fields.repository.ts";
import { toDealActivity } from "./activity.rules.ts";
import { customersOf, dealEvent } from "./deals.schemas.ts";
import type { DealEvent, DealRow, DealValues } from "./deals.schemas.ts";

type Changes = Partial<Omit<DealValues, "addedOn">>;
const toDay = (day: string | null) => day && new Date(day);
/** As the database takes it. */
const toColumns = ({
  once,
  monthly,
  closesOn,
  closedOn,
  startsOn,
  endsOn,
  ...values
}: Changes) => ({
  ...values,
  ...(once !== undefined && { once: once === null ? null : BigInt(once) }),
  ...(monthly !== undefined && { monthly: monthly === null ? null : BigInt(monthly) }),
  ...(closesOn !== undefined && { closesOn: toDay(closesOn) }),
  ...(closedOn !== undefined && { closedOn: toDay(closedOn) }),
  ...(startsOn !== undefined && { startsOn: toDay(startsOn) }),
  ...(endsOn !== undefined && { endsOn: toDay(endsOn) }),
});

/** The deals of one workspace, inside one transaction. Everyone in it sees all of them. */
export function dealRecords(tx: Transaction, workspaceId: string) {
  // The amounts fit a float without loss.
  const rows = (which: Prisma.Sql) => tx.$queryRaw<Array<DealRow>>`
    SELECT d."id", d."name", d."description", d."once"::float8 AS "once",
      d."monthly"::float8 AS "monthly", d."source"::text AS "source",
      to_char(d."closes_on", 'YYYY-MM-DD') AS "closesOn", d."trashed_at" AS "trashedAt",
      d."state"::text AS "state", to_char(d."closed_on", 'YYYY-MM-DD') AS "closedOn",
      d."lost_reason"::text AS "lostReason", d."lost_note" AS "lostNote",
      to_char(d."starts_on", 'YYYY-MM-DD') AS "startsOn",
      to_char(d."ends_on", 'YYYY-MM-DD') AS "endsOn", d."will_renew" AS "willRenew",
      to_char(d."added_on", 'YYYY-MM-DD') AS "addedOn",
      CASE WHEN project."id" IS NOT NULL
        THEN json_build_object('id', project."id", 'name', project."name") END AS "project",
      CASE WHEN old."id" IS NOT NULL
        THEN json_build_object('id', old."id", 'name', old."name") END AS "renews",
      CASE WHEN next."id" IS NOT NULL THEN json_build_object(
        'id', next."id", 'name', next."name", 'state', next."state", 'stage', next_stage."name"
      ) END AS "renewal",
      json_build_object('id', c."id", 'name', c."name") AS "company",
      json_build_object('id', s."id", 'name', s."name") AS "stage",
      CASE WHEN d."owner_id" IS NOT NULL
        THEN json_build_object('userId', d."owner_id", 'name', person."name") END AS "owner",
      CASE WHEN sent."id" IS NOT NULL
        THEN json_build_object('id', sent."id", 'name', sent."name") END AS "sentBy",
      CASE WHEN main."id" IS NOT NULL
        THEN json_build_object('id', main."id", 'name', main."name") END AS "mainContact", (
        SELECT coalesce(json_agg(
          json_build_object('id', l."id", 'name', l."name") ORDER BY lower(l."name"), l."id"
        ), '[]') FROM "deal_label" dl
        JOIN "label" l ON l."workspace_id" = dl."workspace_id" AND l."id" = dl."label_id"
        WHERE dl."workspace_id" = d."workspace_id" AND dl."deal_id" = d."id"
      ) AS "labels",
      ${lastContactAmong(Prisma.sql`
        SELECT * FROM "sales_activity" WHERE "workspace_id" = d."workspace_id" AND "deal_id" = d."id"
      `)} AS "lastContact",
      ${fieldsOf("deal", "d")} AS "fields"
    FROM "deal" d
    JOIN "company" c ON c."workspace_id" = d."workspace_id" AND c."id" = d."company_id"
    JOIN "deal_stage" s ON s."workspace_id" = d."workspace_id" AND s."id" = d."stage_id"
    LEFT JOIN "user" person ON person."id" = d."owner_id"
    LEFT JOIN "contact" sent ON sent."workspace_id" = d."workspace_id"
      AND sent."id" = d."sent_by_id" AND sent."trashed_at" IS NULL
    LEFT JOIN "contact" main ON main."workspace_id" = d."workspace_id"
      AND main."id" = d."main_contact_id" AND main."trashed_at" IS NULL
    LEFT JOIN "project" ON project."workspace_id" = d."workspace_id"
      AND project."id" = d."project_id" AND project."trashed_at" IS NULL
    LEFT JOIN "deal" old ON old."workspace_id" = d."workspace_id"
      AND old."id" = d."renews_id" AND old."trashed_at" IS NULL
    LEFT JOIN "deal" next ON next."workspace_id" = d."workspace_id"
      AND next."renews_id" = d."id" AND next."trashed_at" IS NULL
    LEFT JOIN "deal_stage" next_stage ON next_stage."workspace_id" = next."workspace_id"
      AND next_stage."id" = next."stage_id"
    WHERE d."workspace_id" = ${workspaceId}::uuid AND ${which}
    ORDER BY lower(d."name"), d."id"`;
  const history = async (which: Prisma.WorkEventWhereInput) => {
    const events = await historyOf(tx, { workspaceId, ...which }, (event) =>
      dealEvent.parse(event),
    );
    const names = {
      person: await namesOf(tx, workspaceId, events.flatMap(ownersIn)),
      customer: await customerNames(tx, workspaceId, events.flatMap(customersOf)),
    };
    return events.map((event) => ({ dealId: event.dealId, line: toDealActivity(event, names) }));
  };
  /** What an issue says about them, without those in Trash, by name. */
  const choices = (which: Prisma.Sql) => tx.$queryRaw<Array<DealChoice>>`
    SELECT "id", "name", "company_id" AS "companyId", "state"::text AS "state" FROM "deal"
    WHERE "workspace_id" = ${workspaceId}::uuid AND "trashed_at" IS NULL AND ${which}
    ORDER BY lower("name"), "id"`;
  return {
    ...salesLinks(tx, workspaceId, "deal"),

    choices: () => choices(Prisma.sql`true`),

    /** Those that an issue stands on. */
    ofIssues: () =>
      choices(Prisma.sql`"id" IN (
        SELECT "deal_id" FROM "issue"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "trashed_at" IS NULL
      )`),

    choice: async (id: string) => (await choices(Prisma.sql`"id" = ${id}::uuid`))[0],

    live: () => rows(Prisma.sql`d."trashed_at" IS NULL`),

    /** Also returns one in Trash. */
    find: async (id: string) => (await rows(Prisma.sql`d."id" = ${id}::uuid`))[0],

    /** Of a company that is not in Trash, by name. */
    ofCompany: (companyId: string) =>
      rows(Prisma.sql`d."company_id" = ${companyId}::uuid AND d."trashed_at" IS NULL`),

    /** Behind a project, by name, without those in Trash. */
    ofProject: (projectId: string) => tx.$queryRaw<Array<ProjectDeal>>`
      SELECT "id", "name", "state"::text AS "state", "once"::float8 AS "once",
        "monthly"::float8 AS "monthly" FROM "deal"
      WHERE "workspace_id" = ${workspaceId}::uuid AND "project_id" = ${projectId}::uuid
        AND "trashed_at" IS NULL
      ORDER BY lower("name"), "id"`,

    /** A deal in Trash no longer is the renewal, so that another one can be. */
    releaseRenewal: async (id: string) => {
      await tx.deal.updateMany({
        where: { workspaceId, renewsId: id, trashedAt: { not: null } },
        data: { renewsId: null },
      });
    },

    /** What the request with this ID changed, or null when nobody sent it yet. */
    event: (id: string) =>
      tx.workEvent.findFirst({ where: { workspaceId, id }, select: { dealId: true } }),

    trashed: () => trashedOf(tx, workspaceId, "deal"),

    activity: async (dealId: string) => (await history({ dealId })).map(({ line }) => line),

    /** Of all deals of a company that are not in Trash. */
    activityFor: (companyId: string) => history({ deal: { companyId, trashedAt: null } }),

    /** Returns false when the ID is taken, also by one that is about to be purged. */
    create: async ({
      addedOn,
      ...deal
    }: Changes &
      Pick<DealRow, "id"> &
      Pick<DealValues, "name" | "description" | "companyId" | "stageId" | "addedOn">) => {
      const { id, name, description, companyId, stageId } = deal;
      const { count } = await tx.deal.createMany({
        data: {
          ...toColumns(deal),
          workspaceId,
          id,
          name,
          description,
          companyId,
          stageId,
          addedOn: new Date(addedOn),
        },
        skipDuplicates: true,
      });
      return count === 1;
    },

    change: async (id: string, values: Changes) => {
      await tx.deal.updateMany({ where: { workspaceId, id }, data: toColumns(values) });
    },

    /** On its own, so its company no longer brings it back. */
    setTrashedAt: async (id: string, trashedAt: Date | null) => {
      await tx.deal.updateMany({
        where: { workspaceId, id },
        data: { trashedAt, trashedWithCompany: false },
      });
    },

    /** `position` is its number among the news of the deal, and `id` that of the request. */
    record: async (
      { id: actorId, runId }: Signer,
      dealId: string,
      event: DealEvent,
      { position = null, id }: { position?: number | null; id?: string } = {},
    ) => {
      await tx.workEvent.createMany({
        data: { workspaceId, dealId, actorId, runId, position, ...(id && { id }), ...event },
      });
    },

    /** Whoever is the main contact stops being it when they no longer take part. */
    setContact: async (dealId: string, contactId: string, isOn: boolean) => {
      const pair = { workspaceId, dealId, contactId };
      await (isOn
        ? tx.dealContact.createMany({ data: pair, skipDuplicates: true })
        : tx.dealContact.deleteMany({ where: pair }));
    },

    setLabel: async (dealId: string, labelId: string, isOn: boolean) => {
      const pair = { workspaceId, dealId, labelId };
      await (isOn
        ? tx.dealLabel.createMany({ data: pair })
        : tx.dealLabel.deleteMany({ where: pair }));
    },

    releaseOwner: (userId: string) => releaseOwned(tx, workspaceId, "deal", userId),
  };
}
