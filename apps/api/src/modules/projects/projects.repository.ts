import { Prisma } from "@company/db";
import type { Transaction } from "@company/db";
import { isOpenProject, projectStatus } from "@company/shared";
import { actorFields, authorOf, namesOf, runFields, threadOf } from "../../database/actors.ts";
import type { Signer } from "../../database/actors.ts";
import { closeToBest, ranked, rankedBy } from "../../database/ranking.ts";
import type { Wanted } from "../../database/ranking.ts";
import { toProjectActivity } from "./activity.rules.ts";
import { leadsIn, projectEvent } from "./projects.schemas.ts";
import type { ProjectEvent, ProjectRow, ProjectValues } from "./projects.schemas.ts";

const OPEN_STATUSES = projectStatus.options.filter(isOpenProject);

type Kind = Prisma.ProjectCreateManyInput["kind"];
interface Named {
  id: string;
  name: string;
}
type Ref = Named & { kind: Kind };

type Target = { kind: "page"; pageId: string } | { kind: "web"; url: string; title: string };

const toDay = (day: string | null) => day && new Date(day);

const updateFields = {
  id: true,
  health: true,
  body: true,
  createdAt: true,
  author: { select: actorFields },
  run: { select: runFields },
} satisfies Prisma.WorkUpdateSelect;
const toUpdate = <Row extends Prisma.WorkUpdateGetPayload<{ select: typeof updateFields }>>({
  createdAt,
  author,
  run,
  ...update
}: Row) => ({
  ...update,
  by: authorOf(author),
  at: createdAt.toISOString(),
  thread: threadOf(run),
});

/**
 * The projects of one workspace, or its objectives, inside one transaction. Everyone in it sees all
 * of them. An ID of the other kind is not found here.
 */
export function projectRecords(tx: Transaction, workspaceId: string, kind: Kind) {
  // Milestones and issues are counted apart. Joined, each issue would come once for each milestone.
  const rows = (which: Prisma.Sql) => tx.$queryRaw<Array<ProjectRow>>`
    SELECT p."id", p."name", p."summary", p."lead_id" AS "leadId",
      CASE WHEN p."lead_id" IS NOT NULL THEN json_build_object(
        'userId', p."lead_id", 'name', person."name"
      ) END AS "lead", p."status"::text AS "status", to_char(p."start_on", 'YYYY-MM-DD') AS "startOn",
      to_char(p."target_on", 'YYYY-MM-DD') AS "targetOn", p."trashed_at" AS "trashedAt",
      p."company_id" AS "companyId", CASE WHEN company."id" IS NOT NULL
        THEN json_build_object('id', company."id", 'name', company."name") END AS "company", (
        SELECT coalesce(json_agg(json_build_object(
          'id', m."id", 'name', m."name", 'dueOn', to_char(m."due_on", 'YYYY-MM-DD')
        ) ORDER BY m."due_on", m."name", m."id"), '[]') FROM "milestone" m
        WHERE m."workspace_id" = p."workspace_id" AND m."project_id" = p."id"
      ) AS "milestones", (
        SELECT coalesce(json_agg(json_build_object(
          'status', i."status", 'milestoneId', i."milestone_id"
        )), '[]') FROM "issue" i
        WHERE i."workspace_id" = p."workspace_id" AND i."project_id" = p."id" AND i."trashed_at" IS NULL
      ) AS "issues", (
        SELECT coalesce(json_agg(
          json_build_object('id', o."id", 'name', o."name") ORDER BY lower(o."name"), o."id"
        ), '[]') FROM "objective_project" s
        JOIN "project" o ON o."workspace_id" = s."workspace_id" AND o."id" = s."objective_id"
        WHERE s."workspace_id" = p."workspace_id" AND s."project_id" = p."id" AND o."trashed_at" IS NULL
      ) AS "objectives", (
        SELECT coalesce(json_agg(json_build_object('id', o."id", 'status', o."status")), '[]')
        FROM "objective_project" s
        JOIN "project" o ON o."workspace_id" = s."workspace_id" AND o."id" = s."project_id"
        WHERE s."workspace_id" = p."workspace_id" AND s."objective_id" = p."id" AND o."trashed_at" IS NULL
      ) AS "projects", CASE WHEN latest."health" IS NOT NULL THEN json_build_object(
        'health', latest."health", 'at', latest."created_at",
        'by', json_build_object('name', coalesce(account."name", author."name"), 'face', author."face")
      ) END AS "latest"
    FROM "project" p LEFT JOIN "user" person ON person."id" = p."lead_id"
    LEFT JOIN "company" ON company."workspace_id" = p."workspace_id"
      AND company."id" = p."company_id" AND company."trashed_at" IS NULL
    LEFT JOIN LATERAL (
      SELECT u."health", u."created_at", u."author_id" FROM "work_update" u
      WHERE u."workspace_id" = p."workspace_id" AND u."project_id" = p."id"
      ORDER BY u."created_at" DESC, u."id" DESC LIMIT 1
    ) latest ON true
    LEFT JOIN "actor" author
      ON author."workspace_id" = p."workspace_id" AND author."id" = latest."author_id"
    LEFT JOIN "user" account ON account."id" = author."user_id"
    WHERE p."workspace_id" = ${workspaceId}::uuid AND p."kind" = ${kind}::project_kind AND ${which}
    ORDER BY lower(p."name"), p."id"`;
  return {
    live: () => rows(Prisma.sql`p."trashed_at" IS NULL`),

    /** Those with these IDs, by name. */
    withIds: (ids: Array<string>) => rows(Prisma.sql`p."id" = ANY(${ids}::uuid[])`),

    /** What an issue can be put into, by name. Milestones come in the order of their days. */
    choices: () => tx.$queryRaw<
      Array<
        Named &
          Pick<ProjectValues, "status" | "leadId" | "companyId"> & { milestones: Array<Named> }
      >
    >`
      SELECT p."id", p."name", p."status"::text AS "status", p."lead_id" AS "leadId",
        company."id" AS "companyId", (
        SELECT coalesce(json_agg(
          json_build_object('id', m."id", 'name', m."name") ORDER BY m."due_on", m."name", m."id"
        ), '[]') FROM "milestone" m
        WHERE m."workspace_id" = p."workspace_id" AND m."project_id" = p."id"
      ) AS "milestones"
      FROM "project" p LEFT JOIN "company" ON company."workspace_id" = p."workspace_id"
        AND company."id" = p."company_id" AND company."trashed_at" IS NULL
      WHERE p."workspace_id" = ${workspaceId}::uuid
        AND p."kind" = ${kind}::project_kind AND p."trashed_at" IS NULL
      ORDER BY lower(p."name"), p."id"`,

    /**
     * Those that fit best by name and summary, without those in Trash. `total` counts all that fit.
     * With `among`, only these can fit.
     */
    search: async (wanted: Wanted, limit: number, among: Array<string> | null) => {
      const found = await rankedBy(
        tx,
        () => tx.$queryRaw<Array<Named & { summary: string | null; total: number }>>`
        WITH ${ranked(wanted, {
          seen: Prisma.sql`SELECT "id" FROM "project" WHERE "workspace_id" = ${workspaceId}::uuid
            AND "kind" = ${kind}::project_kind AND "trashed_at" IS NULL
              ${among ? Prisma.sql`AND "id" = ANY(${among}::uuid[])` : Prisma.empty}`,
          of: "project_id",
        })}
        SELECT p."id", p."name", p."summary", count(*) OVER ()::int AS "total" FROM best
        JOIN "project" p ON p."workspace_id" = ${workspaceId}::uuid AND p."id" = best."owner"
        WHERE ${closeToBest(Prisma.sql`best`)}
        ORDER BY best."fit" DESC, p."id" LIMIT ${limit}`,
      );
      return {
        total: found[0]?.total ?? 0,
        found: found.map(({ id, name, summary }) => ({ id, name, summary })),
      };
    },

    /** Also returns one in Trash. */
    find: async (id: string) => (await rows(Prisma.sql`p."id" = ${id}::uuid`))[0],

    /** Of both kinds. */
    trashed: () =>
      tx.$queryRaw<Array<Ref & { trashedAt: Date }>>`
        SELECT "id", "name", "kind"::text AS "kind", "trashed_at" AS "trashedAt" FROM "project"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "trashed_at" IS NOT NULL
        ORDER BY "trashed_at" DESC, "id"`,

    /**
     * What it links to and the acting person can open, by title. Row-level security leaves out the
     * rest, and pages in Trash.
     */
    links: async (id: string) => {
      const links = await tx.$queryRaw<
        Array<{ id: string; isHome: boolean; pageId: string | null; url: string; title: string }>
      >`
        SELECT l."id", l."is_home" AS "isHome", l."page_id" AS "pageId", l."url",
          coalesce(r."title", l."title") AS "title"
        FROM "project_link" l
        LEFT JOIN "page" p ON p."workspace_id" = l."workspace_id" AND p."id" = l."page_id"
        LEFT JOIN "page_revision" r
          ON r."workspace_id" = p."workspace_id" AND r."page_id" = p."id" AND r."number" = p."revision"
        WHERE l."workspace_id" = ${workspaceId}::uuid AND l."project_id" = ${id}::uuid
          AND (l."page_id" IS NULL OR r."title" IS NOT NULL)
        ORDER BY lower(coalesce(r."title", l."title")), l."id"`;
      const home = links.find(({ isHome }) => isHome);
      return {
        home: home?.pageId ? { id: home.pageId, title: home.title } : null,
        links: links
          .filter(({ isHome }) => !isHome)
          .map(({ id: linkId, pageId, url, title }) =>
            pageId === null
              ? { kind: "web" as const, id: linkId, url, title }
              : { kind: "page" as const, id: linkId, pageId, title },
          ),
      };
    },

    /** What links to a page, of both kinds, by name, without those in Trash. */
    ofPage: (pageId: string) =>
      tx.$queryRaw<Array<Ref>>`
        SELECT p."id", p."name", p."kind"::text AS "kind" FROM "project_link" l
        JOIN "project" p ON p."workspace_id" = l."workspace_id" AND p."id" = l."project_id"
        WHERE l."workspace_id" = ${workspaceId}::uuid AND l."page_id" = ${pageId}::uuid
          AND p."trashed_at" IS NULL
        ORDER BY lower(p."name"), p."id"`,

    activity: async (projectId: string) => {
      const events = (
        await tx.workEvent.findMany({
          where: { workspaceId, projectId },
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
        ...projectEvent.parse({ kind, detail }),
        by: authorOf(actor),
        at: createdAt.toISOString(),
        thread: threadOf(run),
      }));
      const nameOf = await namesOf(tx, workspaceId, events.flatMap(leadsIn));
      return events.map((event) => toProjectActivity(event, nameOf));
    },

    /** Returns false when the ID is taken, also by one that is about to be purged. */
    create: async ({ startOn, targetOn, ...values }: { id: string } & ProjectValues) => {
      const { count } = await tx.project.createMany({
        data: { workspaceId, kind, ...values, startOn: toDay(startOn), targetOn: toDay(targetOn) },
        skipDuplicates: true,
      });
      return count === 1;
    },

    change: async (id: string, { startOn, targetOn, ...values }: Partial<ProjectValues>) => {
      await tx.project.updateMany({
        where: { workspaceId, id },
        data: {
          ...values,
          ...(startOn !== undefined && { startOn: toDay(startOn) }),
          ...(targetOn !== undefined && { targetOn: toDay(targetOn) }),
        },
      });
    },

    setTrashedAt: async (id: string, trashedAt: Date | null) => {
      await tx.project.updateMany({ where: { workspaceId, id }, data: { trashedAt } });
    },

    record: async ({ id: actorId, runId }: Signer, projectId: string, event: ProjectEvent) => {
      await tx.workEvent.createMany({
        data: { workspaceId, projectId, actorId, runId, ...event },
      });
    },

    issueIds: async (projectId: string) =>
      (
        await tx.issue.findMany({
          where: { workspaceId, projectId, trashedAt: null },
          select: { id: true },
        })
      ).map(({ id }) => id),

    saveMilestone: async (
      projectId: string,
      id: string,
      { name, dueOn }: { name: string; dueOn: string },
    ) => {
      const values = { name, dueOn: new Date(dueOn) };
      await tx.milestone.upsert({
        where: { workspaceId_projectId_id: { workspaceId, projectId, id } },
        create: { workspaceId, projectId, id, ...values },
        update: values,
      });
    },

    /** Its issues stay in the project, and those that are not in Trash say that they lost it. */
    deleteMilestone: async (
      { id: actorId, runId }: Signer,
      { id: projectId, name }: Named,
      milestone: Named,
    ) => {
      const project = { id: projectId, name };
      const detail = JSON.stringify({
        from: { project, milestone },
        to: { project, milestone: null },
      });
      await tx.$executeRaw`
        INSERT INTO "work_event" ("workspace_id", "issue_id", "actor_id", "run_id", "kind", "detail")
        SELECT "workspace_id", "id", ${actorId}::uuid, ${runId}::uuid, 'project', ${detail}::jsonb
        FROM "issue" WHERE "workspace_id" = ${workspaceId}::uuid AND "project_id" = ${projectId}::uuid
          AND "milestone_id" = ${milestone.id}::uuid AND "trashed_at" IS NULL`;
      await tx.milestone.deleteMany({ where: { workspaceId, projectId, id: milestone.id } });
    },

    addHome: async (projectId: string, pageId: string) => {
      await tx.projectLink.createMany({ data: { workspaceId, projectId, pageId, isHome: true } });
    },

    addLink: async (projectId: string, { kind: _, ...target }: Target) => {
      await tx.projectLink.createMany({
        data: { workspaceId, projectId, isHome: false, ...target },
      });
    },

    removeLink: async (projectId: string, id: string) => {
      await tx.projectLink.deleteMany({ where: { workspaceId, projectId, id } });
    },

    /** Of an objective. Both ends are there already. */
    setServed: async (objectiveId: string, projectId: string, isServed: boolean) => {
      const pair = { workspaceId, objectiveId, projectId };
      await (isServed
        ? tx.objectiveProject.createMany({ data: pair })
        : tx.objectiveProject.deleteMany({ where: pair }));
    },

    /** The newest first, or only the newest. */
    updates: async (projectId: string, limit?: number) =>
      (
        await tx.workUpdate.findMany({
          where: { workspaceId, projectId },
          select: updateFields,
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          ...(limit !== undefined && { take: limit }),
        })
      ).map(toUpdate),

    /** The updates of all projects of a customer that are not in Trash. */
    updatesFor: async (companyId: string) =>
      (
        await tx.workUpdate.findMany({
          where: { workspaceId, project: { companyId, trashedAt: null } },
          select: { ...updateFields, project: { select: { id: true, name: true } } },
        })
      ).map(toUpdate),

    authorOfUpdate: async (projectId: string, id: string) =>
      (
        await tx.workUpdate.findUnique({
          where: { workspaceId_projectId_id: { workspaceId, projectId, id } },
          select: { authorId: true },
        })
      )?.authorId,

    addUpdate: async (
      { id: authorId, runId }: Signer,
      projectId: string,
      update: Pick<Prisma.WorkUpdateCreateManyInput, "id" | "health" | "body">,
    ) => {
      await tx.workUpdate.createMany({
        data: { workspaceId, projectId, authorId, runId, ...update },
      });
    },

    /**
     * For someone who leaves, of both kinds. Open ones lose their lead, also in Trash, and say so.
     * Closed ones keep the name.
     */
    releaseLead: async (userId: string) => {
      const detail = JSON.stringify({ userId });
      await tx.$executeRaw`
        WITH cleared AS (
          UPDATE "project" SET "lead_id" = NULL
          WHERE "workspace_id" = ${workspaceId}::uuid AND "lead_id" = ${userId}::uuid
            AND "status" = ANY(${OPEN_STATUSES}::project_status[])
          RETURNING "id"
        )
        INSERT INTO "work_event" ("workspace_id", "project_id", "actor_id", "kind", "detail")
        SELECT ${workspaceId}::uuid, "id", scope_actor(), 'lead_left', ${detail}::jsonb FROM cleared`;
    },
  };
}
