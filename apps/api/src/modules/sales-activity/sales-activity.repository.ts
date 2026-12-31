import { Prisma } from "@company/db";
import type { Transaction } from "@company/db";
import type { AboutSales } from "@company/shared";
import { mentionedIn } from "@company/shared";
import { actorFields, authorOf, namesOf, runFields, threadOf } from "../../database/actors.ts";
import { purgeExpired } from "../customers/sales-rows.repository.ts";
import type { WrittenRow } from "./sales-activity.rules.ts";

type Target = Pick<AboutSales, "kind" | "id">;
export interface SalesNewsRow {
  about: AboutSales;
  position: number;
  kind: "comment" | "owner" | "won" | "lost";
  by: { name: string; face: string | null };
  at: Date;
  /** Null when nobody wrote something. */
  body: string | null;
  isMention: boolean;
  /** Whether they got the project of a won deal to lead. */
  leads: boolean;
}

const target = ({ kind, id }: Target) => (kind === "company" ? { companyId: id } : { dealId: id });
const toDay = (day: Date | null) => day?.toISOString().slice(0, 10) ?? null;
const columnOf = ({ kind }: Target) => Prisma.raw(`"${kind}_id"`);

const place = {
  company: { select: { id: true, name: true } },
  deal: { select: { id: true, name: true } },
} satisfies Prisma.SalesActivitySelect;
type Named = { id: string; name: string } | null;
/** The table checks that it is one of the two. */
const aboutOf = ({ company, deal }: { company: Named; deal: Named }): AboutSales =>
  company ? { kind: "company", ...company } : { kind: "deal", id: "", name: "", ...deal };

/**
 * What people and agents write about companies and deals, who follows these and what is new there.
 * All that writes needs the workspace alone, except `setFollowing` and `read`, for which nobody else
 * may write at the same time.
 */
export function salesActivityRecords(tx: Transaction, workspaceId: string) {
  /** The first one first, also those that were deleted. */
  const list = async (where: Prisma.SalesActivityWhereInput): Promise<Array<WrittenRow>> => {
    const rows = await tx.salesActivity.findMany({
      where: { workspaceId, ...where },
      select: {
        id: true,
        ...place,
        kind: true,
        parentId: true,
        authorId: true,
        body: true,
        day: true,
        createdAt: true,
        editedAt: true,
        author: { select: actorFields },
        run: { select: runFields },
        contacts: {
          select: { contact: { select: { id: true, name: true } } },
          orderBy: { contact: { name: "asc" } },
        },
      },
      orderBy: { createdAt: "asc" },
    });
    const written = rows.map((row) => ({ row, named: mentionedIn(row.body ?? "") }));
    const nameOf = await namesOf(
      tx,
      workspaceId,
      written.flatMap(({ named }) => named.map(({ id }) => id)),
    );
    return written.map(
      ({
        row: { company, deal, author, run, createdAt, editedAt, day, contacts, ...activity },
        named,
      }) => ({
        ...activity,
        about: aboutOf({ company, deal }),
        by: authorOf(author),
        at: createdAt.toISOString(),
        mentions: named.map((it) => ({ ...it, name: nameOf(it.id) })),
        editedAt: editedAt?.toISOString() ?? null,
        thread: threadOf(run),
        day: toDay(day),
        contacts: contacts.map(({ contact }) => contact),
      }),
    );
  };
  const find = async (where: Prisma.SalesActivityWhereUniqueInput) => {
    const row = await tx.salesActivity.findUnique({
      where,
      select: {
        id: true,
        ...place,
        kind: true,
        parentId: true,
        authorId: true,
        body: true,
        day: true,
      },
    });
    return row && { ...row, about: aboutOf(row), day: toDay(row.day) };
  };
  const setContacts = async (activityId: string, contactIds: Array<string>) => {
    await tx.salesActivityContact.deleteMany({
      where: { workspaceId, activityId, contactId: { notIn: contactIds } },
    });
    await tx.salesActivityContact.createMany({
      data: contactIds.map((contactId) => ({ workspaceId, activityId, contactId })),
      skipDuplicates: true,
    });
  };
  return {
    of: (about: Target) => list(target(about)),

    /** Of all deals of a company that are not in Trash. */
    ofDealsFor: (companyId: string) => list({ deal: { companyId, trashedAt: null } }),

    /** In which this contact took part, without those about what is in Trash. */
    withContact: (contactId: string) =>
      list({
        contacts: { some: { contactId } },
        OR: [{ company: { trashedAt: null } }, { deal: { trashedAt: null } }],
      }),

    /** Also returns one that was deleted, whose `body` is null. */
    find: (id: string) => find({ workspaceId_id: { workspaceId, id } }),

    /** Also of what is in Trash, until that is purged. */
    withMessageId: async (messageId: string) => {
      await purgeExpired(tx, workspaceId);
      return find({ workspaceId_messageId: { workspaceId, messageId } });
    },

    contactsOf: async (activityId: string) =>
      (
        await tx.salesActivityContact.findMany({
          where: { workspaceId, activityId },
          select: { contactId: true },
        })
      ).map(({ contactId }) => contactId),

    /** Returns false when the ID is taken, also by one that is about to be purged. */
    add: async ({
      about,
      day,
      contactIds,
      ...activity
    }: Omit<Prisma.SalesActivityCreateManyInput, "workspaceId" | "companyId" | "dealId" | "day"> & {
      id: string;
      about: Target;
      day: string | null;
      contactIds: Array<string>;
    }) => {
      const { count } = await tx.salesActivity.createMany({
        data: { workspaceId, ...target(about), ...activity, day: day && new Date(day) },
        skipDuplicates: true,
      });
      if (count === 1) {
        await setContacts(activity.id, contactIds);
      }
      return count === 1;
    },

    edit: async (
      id: string,
      { body, logged }: { body: string; logged?: { day: string; contactIds: Array<string> } },
    ) => {
      await tx.salesActivity.updateMany({
        where: { workspaceId, id },
        data: { body, editedAt: new Date(), ...(logged && { day: new Date(logged.day) }) },
      });
      if (logged) {
        await setContacts(id, logged.contactIds);
      }
    },

    /** The Message-ID is free again, so that the same email can be logged where it belongs. */
    remove: async (id: string) => {
      await setContacts(id, []);
      await tx.salesActivity.updateMany({
        where: { workspaceId, id },
        data: { body: null, messageId: null },
      });
    },

    /** The number for the next event or comment that can be news. */
    nextNews: async ({ kind, id }: Target) => {
      const change = {
        where: { workspaceId_id: { workspaceId, id } },
        data: { news: { increment: 1 } },
        select: { news: true },
      };
      const { news } = await (kind === "company"
        ? tx.company.update(change)
        : tx.deal.update(change));
      return news;
    },

    /** How the acting person follows it, with the number of its newest news. */
    followed: async ({ kind, id }: Target, userId: string) => {
      const which = {
        where: { workspaceId_id: { workspaceId, id } },
        select: {
          news: true,
          followers: { where: { userId }, select: { following: true, seen: true } },
        },
      };
      const row = await (kind === "company"
        ? tx.company.findUnique(which)
        : tx.deal.findUnique(which));
      const [follower] = row?.followers ?? [];
      return {
        news: row?.news ?? 0,
        following: follower?.following ?? false,
        seen: follower?.seen ?? null,
      };
    },

    /**
     * Makes these people follow it, with everything after `seen` as news. Whoever follows it already
     * or stopped stays as they are. An agent follows nothing.
     */
    follow: async (about: Target, userIds: Array<string>, seen: number) => {
      await tx.$executeRaw`
        INSERT INTO "sales_follower" ("workspace_id", ${columnOf(about)}, "user_id", "following", "seen")
        SELECT "workspace_id", ${about.id}::uuid, "user_id", true, ${seen} FROM "membership"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "user_id" = ANY(${userIds}::uuid[])
        ON CONFLICT DO NOTHING`;
    },

    /** Whoever follows again does not get what happened meanwhile. */
    setFollowing: async (about: Target, userId: string, following: boolean, news: number) => {
      const column = columnOf(about);
      await tx.$executeRaw`
        INSERT INTO "sales_follower" AS f ("workspace_id", ${column}, "user_id", "following", "seen")
        VALUES (${workspaceId}::uuid, ${about.id}::uuid, ${userId}::uuid, ${following}, ${news})
        ON CONFLICT ("workspace_id", ${column}, "user_id") DO UPDATE SET
          "following" = excluded."following",
          "seen" = CASE WHEN excluded."following" AND NOT f."following" THEN excluded."seen" ELSE f."seen" END`;
    },

    /** Never goes back. Does nothing for someone without a row, for whom nothing is news. */
    read: async (about: Target, userId: string, through: number) => {
      await tx.salesFollower.updateMany({
        where: { workspaceId, ...target(about), userId, seen: { lt: through } },
        data: { seen: through },
      });
    },

    /**
     * What others did since this person saw each company and deal, for the `limit` ones with the newest
     * news. The newest first. Whoever follows hears of comments and of the end of a deal. Becoming the
     * owner, getting its project to lead and being named, also in a call, meeting or email, reach
     * someone also after they stopped following.
     */
    news: async (userId: string, limit: number) => {
      const rows = await tx.$queryRaw<Array<SalesNewsRow>>`
        WITH fresh AS MATERIALIZED (
          SELECT f."id" AS "follower", n.*, CASE WHEN c."id" IS NULL
            THEN json_build_object('kind', 'deal', 'id', d."id", 'name', d."name")
            ELSE json_build_object('kind', 'company', 'id', c."id", 'name', c."name") END AS "about"
          FROM "sales_follower" f
          LEFT JOIN "company" c ON c."workspace_id" = f."workspace_id" AND c."id" = f."company_id"
            AND c."trashed_at" IS NULL AND c."news" > f."seen"
          LEFT JOIN "deal" d ON d."workspace_id" = f."workspace_id" AND d."id" = f."deal_id"
            AND d."trashed_at" IS NULL AND d."news" > f."seen"
          CROSS JOIN LATERAL (
            SELECT a."position", 'comment' AS "kind", a."author_id" AS "by", a."created_at" AS "at", a."body",
              f."user_id" = ANY(a."named") AS "isMention", false AS "leads",
              f."user_id" = ANY(a."named") OR (f."following" AND a."kind" = 'comment') AS "isNews"
            FROM "sales_activity" a
            WHERE a."workspace_id" = f."workspace_id" AND (a."company_id" = c."id" OR a."deal_id" = d."id")
              AND a."position" > f."seen" AND a."body" IS NOT NULL
            UNION ALL
            SELECT e."position", e."kind", e."actor_id", e."created_at", NULL, false,
              coalesce(e."detail"->>'leadId' = f."user_id"::text, false),
              CASE WHEN e."kind" = 'owner' THEN e."detail"->>'to' = f."user_id"::text
                ELSE f."following" OR coalesce(e."detail"->>'leadId' = f."user_id"::text, false) END
            FROM "work_event" e
            WHERE e."workspace_id" = f."workspace_id" AND (e."company_id" = c."id" OR e."deal_id" = d."id")
              AND e."position" > f."seen"
          ) n
          WHERE f."workspace_id" = ${workspaceId}::uuid AND f."user_id" = ${userId}::uuid
            AND n."by" <> f."user_id" AND n."isNews"
        ), newest AS (
          SELECT "follower" FROM fresh GROUP BY "follower" ORDER BY max("at") DESC, "follower" LIMIT ${limit}
        )
        SELECT n."about", n."position", n."kind", n."at", n."body", n."isMention", n."leads",
          json_build_object('name', coalesce(account."name", author."name"), 'face', author."face") AS "by"
        FROM fresh n
        JOIN newest ON newest."follower" = n."follower"
        JOIN "actor" author ON author."workspace_id" = ${workspaceId}::uuid AND author."id" = n."by"
        LEFT JOIN "user" account ON account."id" = author."user_id"
        ORDER BY n."at" DESC, n."position" DESC`;
      return {
        rows,
        nameOf: await namesOf(
          tx,
          workspaceId,
          rows.flatMap(({ body }) => mentionedIn(body ?? "")).map(({ id }) => id),
        ),
      };
    },
  };
}
