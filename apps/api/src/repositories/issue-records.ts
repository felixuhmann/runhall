import { Prisma } from "@company/db";
import type { Transaction } from "@company/db";
import { OPEN_STATUSES, peopleIn, toActivity, workEvent } from "../domain/issue.ts";
import type { TextLine, WorkEvent } from "../domain/issue.ts";
import { actorFields, authorOf, namesOf } from "./actor-records.ts";
import { commentRecords } from "./comment-records.ts";

/** What someone chooses for an issue, beside its text. */
interface Properties {
  status: Prisma.IssueCreateManyInput["status"];
  priority: Prisma.IssueCreateManyInput["priority"];
  assigneeId: string | null;
  /** A day, such as 2027-01-05. */
  dueOn: string | null;
}

interface Text {
  title: string;
  body: string;
}

interface SummaryRow extends Omit<Properties, "assigneeId"> {
  labelIds: Array<string>;
  position: string | null;
  id: string;
  number: number;
  title: string;
  assignee: { userId: string; name: string } | null;
  trashedAt: Date | null;
}

interface IssueRow extends SummaryRow {
  assigneeId: string | null;
  body: string;
  revision: number;
  savedBy: string;
  /** Null when a person saved it. */
  savedByFace: string | null;
  savedById: string;
  savedAt: Date;
  /** When its author began the current version. */
  startedAt: Date;
  news: number;
  /** Null for someone who never had to do with it. */
  follower: { following: boolean; seen: number } | null;
}

// The day is read as text, because a `Date` would be a moment in some time zone.
const summary = Prisma.sql`
  i."id", i."number", r."title", i."status"::text AS "status", i."priority"::text AS "priority",
  CASE WHEN i."assignee_id" IS NOT NULL THEN json_build_object(
    'userId', i."assignee_id", 'name', person."name"
  ) END AS "assignee",
  to_char(i."due_on", 'YYYY-MM-DD') AS "dueOn", i."trashed_at" AS "trashedAt", i."position",
  ARRAY(
    SELECT il."label_id"::text FROM "issue_label" il
    WHERE il."workspace_id" = i."workspace_id" AND il."issue_id" = i."id" ORDER BY 1
  ) AS "labelIds"`;
const current = Prisma.sql`
  "issue" i
  JOIN "issue_revision" r
    ON r."workspace_id" = i."workspace_id" AND r."issue_id" = i."id" AND r."number" = i."revision"
  LEFT JOIN "user" person ON person."id" = i."assignee_id"`;

/** The issues of one workspace, inside one transaction. Everyone in it sees all of them. */
export function issueRecords(tx: Transaction, workspaceId: string) {
  const record = async (
    actorId: string,
    issueId: string,
    event: Pick<WorkEvent, "kind" | "detail">,
    /** Its number among the news of the issue, for what can be news. */
    position: number | null = null,
  ) => {
    await tx.workEvent.createMany({ data: { workspaceId, issueId, actorId, position, ...event } });
  };
  return {
    /** Holds until the transaction ends, so that new issues take turns. The first one makes it. */
    lockCounter: async () => {
      await tx.$executeRaw`
        INSERT INTO "issue_counter" ("workspace_id", "last") VALUES (${workspaceId}::uuid, 0)
        ON CONFLICT ("workspace_id") DO UPDATE SET "last" = "issue_counter"."last"`;
    },

    /** Holds until the transaction ends, so that changes to one issue take turns. */
    lock: async (number: number) => {
      await tx.$queryRaw`
        SELECT 1 FROM "issue" WHERE "workspace_id" = ${workspaceId}::uuid AND "number" = ${number} FOR UPDATE`;
    },

    /** Also returns an issue in Trash. */
    find: async (key: { id: string } | { number: number }) => {
      const [row] = await tx.$queryRaw<Array<IssueRow>>`
        SELECT ${summary}, i."assignee_id" AS "assigneeId", r."body", i."revision", coalesce(account."name", author."name") AS "savedBy",
          author."face" AS "savedByFace", r."author_id" AS "savedById",
          r."created_at" AS "savedAt", r."started_at" AS "startedAt", i."news", (
            SELECT json_build_object('following', f."following", 'seen', f."seen") FROM "issue_follower" f
            WHERE f."workspace_id" = i."workspace_id" AND f."issue_id" = i."id" AND f."user_id" = scope_user()
          ) AS "follower"
        FROM ${current}
        JOIN "actor" author ON author."workspace_id" = r."workspace_id" AND author."id" = r."author_id"
        LEFT JOIN "user" account ON account."id" = author."user_id"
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

    trashed: () =>
      tx.$queryRaw<Array<{ id: string; number: number; title: string; trashedAt: Date }>>`
        SELECT i."id", i."number", r."title", i."trashed_at" AS "trashedAt" FROM ${current}
        WHERE i."workspace_id" = ${workspaceId}::uuid AND i."trashed_at" IS NOT NULL
        ORDER BY i."trashed_at" DESC, i."id"`,

    /** Needs the lock on the counter. Gives the issue the next number. */
    create: async (
      authorId: string,
      {
        id,
        title,
        body,
        status,
        priority,
        assigneeId,
        dueOn,
        labelIds,
      }: { id: string; labelIds: Array<string> } & Text & Properties,
    ) => {
      const { last: number } = await tx.issueCounter.update({
        where: { workspaceId },
        data: { last: { increment: 1 } },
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
        },
      });
      await tx.issueRevision.createMany({
        data: { workspaceId, issueId: id, number: 1, title, body, authorId },
      });
      await tx.issueLabel.createMany({
        data: labelIds.map((labelId) => ({ workspaceId, issueId: id, labelId })),
      });
      return number;
    },

    addRevision: async (
      authorId: string,
      {
        issueId,
        ...revision
      }: Text & {
        issueId: string;
        number: number;
        startedAt?: Date;
      },
    ) => {
      await tx.issueRevision.createMany({ data: { workspaceId, issueId, authorId, ...revision } });
      await tx.issue.updateMany({
        where: { workspaceId, id: issueId },
        data: { revision: revision.number },
      });
    },

    /** Only the acting person's own, and never the first or the current one. */
    deleteRevision: async (issueId: string, number: number) => {
      await tx.issueRevision.deleteMany({ where: { workspaceId, issueId, number } });
    },

    change: async (
      id: string,
      { dueOn, ...values }: Partial<Properties & { position: string }>,
    ) => {
      await tx.issue.updateMany({
        where: { workspaceId, id },
        data: { ...values, ...(dueOn !== undefined && { dueOn: dueOn && new Date(dueOn) }) },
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

    /** What happened to an issue, the oldest first. */
    activity: async (issueId: string) => {
      const texts = await tx.$queryRaw<
        Array<Omit<TextLine, "by" | "at"> & { name: string; face: string | null; at: Date }>
      >`
        SELECT r."number", r."title", lag(r."title") OVER versions AS "before",
          r."body" IS DISTINCT FROM lag(r."body") OVER versions AS "isNewText",
          coalesce(account."name", author."name") AS "name", author."face", r."created_at" AS "at"
        FROM "issue_revision" r
        JOIN "actor" author ON author."workspace_id" = r."workspace_id" AND author."id" = r."author_id"
        LEFT JOIN "user" account ON account."id" = author."user_id"
        WHERE r."workspace_id" = ${workspaceId}::uuid AND r."issue_id" = ${issueId}::uuid
        WINDOW versions AS (ORDER BY r."number")
        ORDER BY r."number"`;
      const rows = await tx.workEvent.findMany({
        where: { workspaceId, issueId },
        select: { kind: true, detail: true, createdAt: true, actor: { select: actorFields } },
        orderBy: { createdAt: "asc" },
      });
      const events = rows.map(({ kind, detail, createdAt, actor }) => ({
        ...workEvent.parse({ kind, detail }),
        by: authorOf(actor),
        at: createdAt.toISOString(),
      }));
      return toActivity(
        texts.map(({ name, face, at, ...text }) => ({
          ...text,
          by: { name, face },
          at: at.toISOString(),
        })),
        events,
        await commentRecords(tx, workspaceId).list(issueId),
        await namesOf(tx, workspaceId, events.flatMap(peopleIn)),
      );
    },
  };
}
