import { Prisma } from "@company/db";
import type { Transaction } from "@company/db";
import {
  OPEN_STATUSES,
  actorsIn,
  namedIn,
  sideAt,
  toActivity,
  workEvent,
} from "../domain/issue.ts";
import type { Relation, TextLine, WorkEvent } from "../domain/issue.ts";
import { actorFields, authorOf, nameOf, namesOf, runFields, threadOf } from "./actor-records.ts";
import type { Signer } from "./actor-records.ts";
import { commentRecords } from "./comment-records.ts";
import { closeToBest, foundIn, ranked, rankedBy } from "./passages.ts";
import type { Wanted } from "./passages.ts";
import type { ThreadRow } from "./thread-records.ts";

type NamedAgent = ThreadRow["agent"];

/** What someone chooses for an issue, beside its text. */
interface Properties {
  status: Prisma.IssueCreateManyInput["status"];
  priority: Prisma.IssueCreateManyInput["priority"];
  assigneeId: string | null;
  /** A day, such as 2027-01-05. */
  dueOn: string | null;
}

/** The project it belongs to, and one of the milestones there. */
type Assignment = { projectId: string; milestoneId: string | null } | null;

interface Text {
  title: string;
  body: string;
}

interface SummaryRow extends Omit<Properties, "assigneeId"> {
  labelIds: Array<string>;
  /** Null while the project is in Trash, although the row keeps both. */
  assignment: Assignment;
  /** Its own customer. Null while that is in Trash, and in a project. */
  companyId: string | null;
  position: string | null;
  id: string;
  number: number;
  title: string;
  assignee: { userId: string; name: string } | null;
  agentId: string | null;
  parent: number | null;
  pointsTo: Array<{ kind: Exclude<Relation["kind"], "parent">; number: number }>;
  trashedAt: Date | null;
}

/** The issues that a search is about. With `isOrdered` they keep their order, whichever fits best. */
export interface Among {
  ids: Array<string>;
  isOrdered: boolean;
}

interface IssueRow extends SummaryRow {
  /** Its own customer, also in Trash. */
  own: { id: string; name: string } | null;
  assigneeId: string | null;
  agent: NamedAgent | null;
  body: string;
  revision: number;
  savedBy: string;
  /** Null when a person saved it. */
  savedByFace: string | null;
  savedById: string;
  /** The run in which an agent saved it. */
  runId: string | null;
  savedAt: Date;
  /** When its author began the current version. */
  startedAt: Date;
  news: number;
  /** Null for someone who never had to do with it. */
  follower: { following: boolean; seen: number } | null;
}

const short = Prisma.sql`
  i."id", i."number", r."title", i."status"::text AS "status",
  CASE WHEN i."assignee_id" IS NOT NULL THEN json_build_object(
    'userId', i."assignee_id", 'name', person."name"
  ) END AS "assignee"`;
// The day is read as text, because a `Date` would be a moment in some time zone.
const summary = Prisma.sql`${short}, i."priority"::text AS "priority", i."agent_id" AS "agentId",
  to_char(i."due_on", 'YYYY-MM-DD') AS "dueOn", i."trashed_at" AS "trashedAt", i."position", (
    SELECT e."target" FROM "issue_relation" e
    WHERE e."workspace_id" = i."workspace_id" AND e."source" = i."number" AND e."kind" = 'parent'
  ) AS "parent", (
    SELECT coalesce(
      json_agg(json_build_object('kind', e."kind", 'number', e."target") ORDER BY e."kind", e."target"), '[]'
    ) FROM "issue_relation" e
    WHERE e."workspace_id" = i."workspace_id" AND e."source" = i."number" AND e."kind" <> 'parent'
  ) AS "pointsTo", ARRAY(
    SELECT il."label_id"::text FROM "issue_label" il
    WHERE il."workspace_id" = i."workspace_id" AND il."issue_id" = i."id" ORDER BY 1
  ) AS "labelIds", CASE WHEN project."id" IS NOT NULL THEN json_build_object(
    'projectId', i."project_id", 'milestoneId', i."milestone_id"
  ) END AS "assignment", CASE WHEN project."id" IS NULL THEN company."id" END AS "companyId"`;
const current = Prisma.sql`
  "issue" i
  JOIN "issue_revision" r
    ON r."workspace_id" = i."workspace_id" AND r."issue_id" = i."id" AND r."number" = i."revision"
  LEFT JOIN "user" person ON person."id" = i."assignee_id"
  LEFT JOIN "project" ON project."workspace_id" = i."workspace_id" AND project."id" = i."project_id"
    AND project."trashed_at" IS NULL
  LEFT JOIN "company" ON company."workspace_id" = i."workspace_id" AND company."id" = i."company_id"
    AND company."trashed_at" IS NULL`;

const asAgent = Prisma.sql`
  json_build_object('id', agent."id", 'name', agent."name", 'face', agent."face")`;

/** The issues of one workspace, inside one transaction. Everyone in it sees all of them. */
export function issueRecords(tx: Transaction, workspaceId: string) {
  const record = async (
    { id: actorId, runId }: Signer,
    issueId: string,
    event: WorkEvent,
    /** Its number among the news of the issue, for what can be news. */
    position: number | null = null,
  ) => {
    await tx.workEvent.createMany({
      data: { workspaceId, issueId, actorId, runId, position, ...event },
    });
  };
  return {
    /**
     * Holds until the transaction ends, so that new issues take turns. Not the lock of the row,
     * because whoever waits for that can be overtaken again and again until their time is up.
     */
    lockCounter: async () => {
      const name = `issue counter:${workspaceId}`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${name}, 0))`;
    },

    /** Holds until the transaction ends, so that changes to one issue take turns. */
    lock: async (number: number) => {
      await tx.$queryRaw`
        SELECT 1 FROM "issue" WHERE "workspace_id" = ${workspaceId}::uuid AND "number" = ${number} FOR UPDATE`;
    },

    /**
     * For a person who gives work on an issue to agents, right after the workspace. So of two of them
     * the second finds the thread that the first one began. A worker never takes it.
     */
    lockThreads: async (number: number) => {
      const name = `issue threads:${workspaceId}:${number}`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${name}, 0))`;
    },

    /** Also of an issue in Trash. */
    idOf: async (number: number) =>
      (
        await tx.issue.findUnique({
          where: { workspaceId_number: { workspaceId, number } },
          select: { id: true },
        })
      )?.id,

    /** Also returns an issue in Trash. */
    find: async (key: { id: string } | { number: number }) => {
      const [row] = await tx.$queryRaw<Array<IssueRow>>`
        SELECT ${summary}, i."assignee_id" AS "assigneeId",
          CASE WHEN agent."id" IS NOT NULL THEN ${asAgent} END AS "agent", r."body", i."revision", coalesce(account."name", author."name") AS "savedBy",
          author."face" AS "savedByFace", r."author_id" AS "savedById", r."run_id" AS "runId",
          r."created_at" AS "savedAt", r."started_at" AS "startedAt", i."news", (
            SELECT json_build_object('id', c."id", 'name', c."name") FROM "company" c
            WHERE c."workspace_id" = i."workspace_id" AND c."id" = i."company_id"
          ) AS "own", (
            SELECT json_build_object('following', f."following", 'seen', f."seen") FROM "issue_follower" f
            WHERE f."workspace_id" = i."workspace_id" AND f."issue_id" = i."id" AND f."user_id" = scope_user()
          ) AS "follower"
        FROM ${current}
        JOIN "actor" author ON author."workspace_id" = r."workspace_id" AND author."id" = r."author_id"
        LEFT JOIN "user" account ON account."id" = author."user_id"
        LEFT JOIN "actor" agent ON agent."workspace_id" = i."workspace_id" AND agent."id" = i."agent_id"
        WHERE i."workspace_id" = ${workspaceId}::uuid AND ${
          "id" in key
            ? Prisma.sql`i."id" = ${key.id}::uuid`
            : Prisma.sql`i."number" = ${key.number}`
        }`;
      return row;
    },

    /**
     * The newest first. With `since`, every issue that changed after that cursor was given out, also
     * those in Trash now. Needs a snapshot, so that the cursor and the rows are of the same moment.
     */
    changed: async (since: string | null) => {
      const [{ cursor }] = await tx.$queryRaw<[{ cursor: string }]>`
        SELECT pg_snapshot_xmin(pg_current_snapshot())::text AS "cursor"`;
      const rows = await tx.$queryRaw<Array<SummaryRow>>`
        SELECT ${summary} FROM ${current}
        WHERE i."workspace_id" = ${workspaceId}::uuid AND ${
          since === null
            ? Prisma.sql`i."trashed_at" IS NULL`
            : Prisma.sql`i."changed_xid" >= ${since}::bigint`
        }
        ORDER BY i."number" DESC`;
      return { cursor, rows };
    },

    /** What the agents on issues are called now, also those that whoever acts cannot use. */
    agents: async () => {
      const rows = await tx.$queryRaw<Array<{ agent: NamedAgent }>>`
        SELECT ${asAgent} AS "agent" FROM "actor" agent
        WHERE agent."workspace_id" = ${workspaceId}::uuid AND agent."id" IN (
          SELECT "agent_id" FROM "issue" WHERE "workspace_id" = ${workspaceId}::uuid
        ) ORDER BY agent."name", agent."id"`;
      return rows.map(({ agent }) => agent);
    },

    prefix: async () => {
      const { issuePrefix } = await tx.workspace.findUniqueOrThrow({
        where: { id: workspaceId },
        select: { issuePrefix: true },
      });
      return issuePrefix;
    },

    /** Whoever wrote the first version, which is never replaced. */
    createdBy: async (issueId: string) => {
      const { author } = await tx.issueRevision.findFirstOrThrow({
        where: { workspaceId, issueId, number: 1 },
        select: { author: { select: actorFields } },
      });
      return nameOf(author);
    },

    /**
     * The best match first, with its best passage and the words found in it, and how many match. The
     * passage can be of a comment, where the people it names have the names of now. `first` is the ID
     * of an issue that comes before all others if it matches. With `among`, only these can match.
     */
    search: async (
      wanted: Wanted,
      limit: number,
      { first, among }: { first: string | null; among: Among | null },
    ) => {
      const order = Prisma.sql`"owner" IS NOT DISTINCT FROM ${first}::uuid DESC, ${
        among?.isOrdered
          ? Prisma.sql`array_position(${among.ids}::uuid[], "owner")`
          : Prisma.sql`"fit" DESC`
      }, "owner"`;
      const rows = await rankedBy(
        tx,
        () => tx.$queryRaw<
          Array<SummaryRow & { text: string; found: Array<string>; total: number }>
        >`
        WITH ${ranked(wanted, {
          seen: Prisma.sql`SELECT "id" FROM "issue"
            WHERE "workspace_id" = ${workspaceId}::uuid AND "trashed_at" IS NULL
              ${among ? Prisma.sql`AND "id" = ANY(${among.ids}::uuid[])` : Prisma.empty}`,
          of: "issue_id",
        })}
        SELECT i.*, p."text", ${foundIn} AS "found", best."total"
        FROM (
          SELECT *, count(*) OVER ()::int AS "total", row_number() OVER (ORDER BY ${order}) AS "place"
          FROM best WHERE ${closeToBest(Prisma.sql`best`)}
          ORDER BY "place" LIMIT ${limit}
        ) best
        -- The limits make the database look up each one, in place of reading all of them.
        CROSS JOIN LATERAL (
          SELECT ${summary} FROM ${current}
          WHERE i."workspace_id" = ${workspaceId}::uuid AND i."id" = best."owner" LIMIT 1
        ) i
        CROSS JOIN LATERAL (
          SELECT * FROM "passage" p WHERE p."workspace_id" = ${workspaceId}::uuid AND p."id" = best."passage" LIMIT 1
        ) p
        ORDER BY best."place"`,
      );
      const nameOf = await namesOf(
        tx,
        workspaceId,
        rows.flatMap(({ text }) => namedIn({ body: text })).map(({ id }) => id),
      );
      return { total: rows[0]?.total ?? 0, rows, nameOf };
    },

    trashed: () =>
      tx.$queryRaw<Array<{ id: string; number: number; title: string; trashedAt: Date }>>`
        SELECT i."id", i."number", r."title", i."trashed_at" AS "trashedAt" FROM ${current}
        WHERE i."workspace_id" = ${workspaceId}::uuid AND i."trashed_at" IS NOT NULL
        ORDER BY i."trashed_at" DESC, i."id"`,

    /** Needs the lock on the counter. Gives the issue the next number. */
    create: async (
      { id: authorId, runId }: Signer,
      {
        id,
        title,
        body,
        status,
        priority,
        assigneeId,
        dueOn,
        labelIds,
        assignment,
        companyId,
      }: Pick<SummaryRow, "id" | "labelIds" | "assignment" | "companyId"> & Text & Properties,
    ) => {
      const { last: number } = await tx.issueCounter.upsert({
        where: { workspaceId },
        create: { workspaceId, last: 1 },
        update: { last: { increment: 1 } },
      });
      await tx.issue.createMany({
        data: {
          workspaceId,
          id,
          number,
          revision: 1,
          status,
          priority,
          assigneeId,
          dueOn: dueOn && new Date(dueOn),
          companyId,
          ...assignment,
        },
      });
      await tx.issueRevision.createMany({
        data: { workspaceId, issueId: id, number: 1, title, body, authorId, runId },
      });
      await tx.issueLabel.createMany({
        data: labelIds.map((labelId) => ({ workspaceId, issueId: id, labelId })),
      });
      return number;
    },

    addRevision: async (
      { id: authorId, runId }: Signer,
      {
        issueId,
        ...revision
      }: Text & {
        issueId: string;
        number: number;
        startedAt?: Date;
      },
    ) => {
      await tx.issueRevision.createMany({
        data: { workspaceId, issueId, authorId, runId, ...revision },
      });
      await tx.issue.updateMany({
        where: { workspaceId, id: issueId },
        data: { revision: revision.number },
      });
    },

    /** Only the acting person's own, and never the first or the current one. */
    deleteRevision: async (issueId: string, number: number) => {
      await tx.issueRevision.deleteMany({ where: { workspaceId, issueId, number } });
    },

    /**
     * Without an assignment or a customer the row keeps the one it has. The project or the company can
     * be in Trash, and nobody would know that it is lost.
     */
    change: async (
      id: string,
      {
        dueOn,
        assignment,
        ...values
      }: Properties &
        Pick<SummaryRow, "agentId" | "position"> &
        Partial<Pick<SummaryRow, "assignment" | "companyId">>,
    ) => {
      await tx.issue.updateMany({
        where: { workspaceId, id },
        data: {
          ...values,
          dueOn: dueOn && new Date(dueOn),
          ...(assignment === null && { projectId: null, milestoneId: null }),
          ...assignment,
        },
      });
    },

    /**
     * Marks issues as changed, so that every list hears of it. For whatever the short form of an issue
     * shows and its row does not hold. Needs the lock of each issue, or the workspace alone.
     */
    touch: async (ids: Array<string>) => {
      await tx.$executeRaw`
        UPDATE "issue" SET "revision" = "revision"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "id" = ANY(${ids}::uuid[])`;
    },

    /** Those that have this company as their own customer. */
    ofCompany: async (companyId: string) =>
      (
        await tx.issue.findMany({
          where: { workspaceId, companyId, trashedAt: null },
          select: { id: true },
        })
      ).map(({ id }) => id),

    /**
     * For a project that comes back from Trash. Its customer counts again, so its issues lose the one
     * that somebody gave them since, also those in Trash. Those that had another one say so. `customer`
     * is that of the project, also in Trash. Needs the workspace alone.
     */
    followCustomer: async (
      { id: actorId, runId }: Signer,
      projectId: string,
      customer: { id: string; name: string; isTrashed: boolean } | null,
    ) => {
      const to = customer && !customer.isTrashed ? { id: customer.id, name: customer.name } : null;
      await tx.$executeRaw`
        WITH own AS (
          SELECT i."id", c."id" AS "companyId", c."name" FROM "issue" i
          JOIN "company" c ON c."workspace_id" = i."workspace_id" AND c."id" = i."company_id"
          WHERE i."workspace_id" = ${workspaceId}::uuid AND i."project_id" = ${projectId}::uuid
        ), cleared AS (
          UPDATE "issue" SET "company_id" = NULL
          WHERE "workspace_id" = ${workspaceId}::uuid AND "id" IN (SELECT "id" FROM own)
        )
        INSERT INTO "work_event" ("workspace_id", "issue_id", "actor_id", "run_id", "kind", "detail")
        SELECT ${workspaceId}::uuid, "id", ${actorId}::uuid, ${runId}::uuid, 'customer', jsonb_build_object(
          'from', jsonb_build_object('id', "companyId", 'name', "name"),
          'to', ${JSON.stringify(to)}::jsonb
        ) FROM own WHERE "companyId" IS DISTINCT FROM ${customer?.id ?? null}::uuid`;
    },

    relate: async (relation: Relation) => {
      await tx.issueRelation.createMany({ data: { workspaceId, ...relation } });
    },

    unrelate: async (relation: Relation) => {
      await tx.issueRelation.deleteMany({ where: { workspaceId, ...relation } });
    },

    isRelated: async (relation: Relation) =>
      (await tx.issueRelation.count({ where: { workspaceId, ...relation } })) > 0,

    /**
     * Whether relations of one kind lead from an issue to another. Also through Trash, because an
     * issue there can come back, but not through one whose 30 days are over.
     */
    leads: async (kind: Relation["kind"], from: number, to: number) => {
      const [{ leads }] = await tx.$queryRaw<[{ leads: boolean }]>`
        WITH RECURSIVE reached("number") AS (
          SELECT ${from}::int
          UNION
          SELECT e."target" FROM "issue_relation" e
          JOIN reached ON reached."number" = e."source"
          JOIN "issue" i ON i."workspace_id" = e."workspace_id" AND i."number" = e."target"
          WHERE e."workspace_id" = ${workspaceId}::uuid AND e."kind" = ${kind}::issue_relation_kind
        )
        SELECT EXISTS (SELECT 1 FROM reached WHERE "number" = ${to}) AS "leads"`;
      return leads;
    },

    /** Both directions, without issues in Trash. */
    relations: async (number: number) => {
      const rows = await tx.$queryRaw<
        Array<Pick<SummaryRow, "id" | "number" | "title" | "status" | "assignee"> & Relation>
      >`
        SELECT ${short}, e."source", e."kind"::text AS "kind", e."target" FROM ${current}
        JOIN "issue_relation" e ON e."workspace_id" = i."workspace_id"
          AND i."number" = CASE WHEN e."source" = ${number} THEN e."target" ELSE e."source" END
        WHERE e."workspace_id" = ${workspaceId}::uuid AND ${number} IN (e."source", e."target")
          AND i."trashed_at" IS NULL
        ORDER BY i."number", e."kind"`;
      return rows.map(({ source, kind, target, ...issue }) => ({
        side: sideAt(number, { source, kind, target }),
        issue,
      }));
    },

    setTrashedAt: async (id: string, trashedAt: Date | null) => {
      await tx.issue.updateMany({ where: { workspaceId, id }, data: { trashedAt } });
    },

    record,

    /**
     * For someone who leaves. Takes them off every issue that is open, also in Trash, and says so in
     * its activity. Closed ones keep the name.
     */
    unassign: async (userId: string) => {
      const detail = JSON.stringify({ userId });
      await tx.$executeRaw`
        WITH cleared AS (
          UPDATE "issue" SET "assignee_id" = NULL
          WHERE "workspace_id" = ${workspaceId}::uuid AND "assignee_id" = ${userId}::uuid
            AND "status" = ANY(${OPEN_STATUSES}::issue_status[])
          RETURNING "id"
        )
        INSERT INTO "work_event" ("workspace_id", "issue_id", "actor_id", "kind", "detail")
        SELECT ${workspaceId}::uuid, "id", scope_actor(), 'assignee_left', ${detail}::jsonb FROM cleared`;
    },

    /** For an agent that is deleted. Takes it off every issue and says so in its activity. */
    releaseAgent: async (agentId: string) => {
      const detail = JSON.stringify({ from: agentId, to: null });
      await tx.$executeRaw`
        WITH cleared AS (
          UPDATE "issue" SET "agent_id" = NULL
          WHERE "workspace_id" = ${workspaceId}::uuid AND "agent_id" = ${agentId}::uuid
          RETURNING "id"
        )
        INSERT INTO "work_event" ("workspace_id", "issue_id", "actor_id", "kind", "detail")
        SELECT ${workspaceId}::uuid, "id", scope_actor(), 'agent', ${detail}::jsonb FROM cleared`;
    },

    /** What happened to an issue, the oldest first. */
    activity: async (issueId: string) => {
      const texts = await tx.$queryRaw<
        Array<Omit<TextLine, "by" | "at"> & { name: string; face: string | null; at: Date }>
      >`
        SELECT r."number", r."title", lag(r."title") OVER versions AS "before",
          r."body" IS DISTINCT FROM lag(r."body") OVER versions AS "isNewText",
          coalesce(account."name", author."name") AS "name", author."face", r."created_at" AS "at",
          CASE WHEN thread."id" IS NOT NULL THEN json_build_object(
            'agentId', thread."agent_id", 'conversationId', thread."id"
          ) END AS "thread"
        FROM "issue_revision" r
        JOIN "actor" author ON author."workspace_id" = r."workspace_id" AND author."id" = r."author_id"
        LEFT JOIN "user" account ON account."id" = author."user_id"
        LEFT JOIN "run" ON "run"."workspace_id" = r."workspace_id" AND "run"."id" = r."run_id"
        LEFT JOIN "conversation" thread
          ON thread."workspace_id" = "run"."workspace_id" AND thread."id" = "run"."conversation_id"
        WHERE r."workspace_id" = ${workspaceId}::uuid AND r."issue_id" = ${issueId}::uuid
        WINDOW versions AS (ORDER BY r."number")
        ORDER BY r."number"`;
      const rows = await tx.workEvent.findMany({
        where: { workspaceId, issueId },
        select: {
          kind: true,
          detail: true,
          createdAt: true,
          actor: { select: actorFields },
          run: { select: runFields },
        },
        orderBy: { createdAt: "asc" },
      });
      const events = rows.map(({ kind, detail, createdAt, actor, run }) => ({
        ...workEvent.parse({ kind, detail }),
        by: authorOf(actor),
        at: createdAt.toISOString(),
        thread: threadOf(run),
      }));
      return toActivity(
        texts.map(({ name, face, at, ...text }) => ({
          ...text,
          by: { name, face },
          at: at.toISOString(),
        })),
        events,
        (await commentRecords(tx, workspaceId).list(issueId)).comments,
        await namesOf(tx, workspaceId, events.flatMap(actorsIn)),
      );
    },
  };
}
