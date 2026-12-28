import { Prisma } from "@company/db";
import type { Transaction } from "@company/db";
import {
  OPEN_PROJECT_STATUSES,
  leadsIn,
  projectEvent,
  toProjectActivity,
} from "../domain/project.ts";
import type { CountedProject, ProjectEvent, ProjectValues } from "../domain/project.ts";
import { actorFields, authorOf, namesOf, runFields, threadOf } from "./actor-records.ts";
import type { Signer } from "./actor-records.ts";
import { closeToBest, ranked, rankedBy } from "./passages.ts";
import type { Wanted } from "./passages.ts";

interface Named {
  id: string;
  name: string;
}

interface ProjectRow extends Named, ProjectValues, CountedProject {
  lead: { userId: string; name: string } | null;
  trashedAt: Date | null;
}

type Target = { kind: "page"; pageId: string } | { kind: "web"; url: string; title: string };

const toDay = (day: string | null) => day && new Date(day);

/** The projects of one workspace, inside one transaction. Everyone in it sees all of them. */
export function projectRecords(tx: Transaction, workspaceId: string) {
  // Milestones and issues are counted apart. Joined, each issue would come once for each milestone.
  const rows = (which: Prisma.Sql) => tx.$queryRaw<Array<ProjectRow>>`
    SELECT p."id", p."name", p."summary", p."lead_id" AS "leadId",
      CASE WHEN p."lead_id" IS NOT NULL THEN json_build_object(
        'userId', p."lead_id", 'name', person."name"
      ) END AS "lead", p."status"::text AS "status", to_char(p."start_on", 'YYYY-MM-DD') AS "startOn",
      to_char(p."target_on", 'YYYY-MM-DD') AS "targetOn", p."trashed_at" AS "trashedAt", (
        SELECT coalesce(json_agg(json_build_object(
          'id', m."id", 'name', m."name", 'dueOn', to_char(m."due_on", 'YYYY-MM-DD')
        ) ORDER BY m."due_on", m."name", m."id"), '[]') FROM "milestone" m
        WHERE m."workspace_id" = p."workspace_id" AND m."project_id" = p."id"
      ) AS "milestones", (
        SELECT coalesce(json_agg(json_build_object(
          'status', i."status", 'milestoneId', i."milestone_id"
        )), '[]') FROM "issue" i
        WHERE i."workspace_id" = p."workspace_id" AND i."project_id" = p."id" AND i."trashed_at" IS NULL
      ) AS "issues"
    FROM "project" p LEFT JOIN "user" person ON person."id" = p."lead_id"
    WHERE p."workspace_id" = ${workspaceId}::uuid AND ${which}
    ORDER BY lower(p."name"), p."id"`;
  return {
    live: () => rows(Prisma.sql`p."trashed_at" IS NULL`),

    /** What an issue can be put into, by name. Milestones come in the order of their days. */
    choices: () => tx.$queryRaw<
      Array<
        Named & { status: ProjectValues["status"]; leadId: string | null; milestones: Array<Named> }
      >
    >`
      SELECT p."id", p."name", p."status"::text AS "status", p."lead_id" AS "leadId", (
        SELECT coalesce(json_agg(
          json_build_object('id', m."id", 'name', m."name") ORDER BY m."due_on", m."name", m."id"
        ), '[]') FROM "milestone" m
        WHERE m."workspace_id" = p."workspace_id" AND m."project_id" = p."id"
      ) AS "milestones"
      FROM "project" p WHERE p."workspace_id" = ${workspaceId}::uuid AND p."trashed_at" IS NULL
      ORDER BY lower(p."name"), p."id"`,

    /** Those that fit best by name and summary, without those in Trash. `total` counts all that fit. */
    search: async (wanted: Wanted, limit: number) => {
      const found = await rankedBy(
        tx,
        () => tx.$queryRaw<Array<Named & { summary: string | null; total: number }>>`
        WITH ${ranked(wanted, {
          seen: Prisma.sql`SELECT "id" FROM "project"
            WHERE "workspace_id" = ${workspaceId}::uuid AND "trashed_at" IS NULL`,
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

    /** Also returns a project in Trash. */
    find: async (id: string) => (await rows(Prisma.sql`p."id" = ${id}::uuid`))[0],

    trashed: () =>
      tx.$queryRaw<Array<Named & { trashedAt: Date }>>`
        SELECT "id", "name", "trashed_at" AS "trashedAt" FROM "project"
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

    /** The projects that link to a page, by name, without those in Trash. */
    ofPage: (pageId: string) =>
      tx.$queryRaw<Array<Named>>`
        SELECT p."id", p."name" FROM "project_link" l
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
        data: { workspaceId, ...values, startOn: toDay(startOn), targetOn: toDay(targetOn) },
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

    /**
     * For someone who leaves. Open projects lose their lead, also in Trash, and say so. Closed ones
     * keep the name.
     */
    releaseLead: async (userId: string) => {
      const detail = JSON.stringify({ userId });
      await tx.$executeRaw`
        WITH cleared AS (
          UPDATE "project" SET "lead_id" = NULL
          WHERE "workspace_id" = ${workspaceId}::uuid AND "lead_id" = ${userId}::uuid
            AND "status" = ANY(${OPEN_PROJECT_STATUSES}::project_status[])
          RETURNING "id"
        )
        INSERT INTO "work_event" ("workspace_id", "project_id", "actor_id", "kind", "detail")
        SELECT ${workspaceId}::uuid, "id", scope_actor(), 'lead_left', ${detail}::jsonb FROM cleared`;
    },
  };
}
