import type { Transaction } from "@company/db";
import { actorFields, authorOf, namesOf, runFields, threadOf } from "../../database/actors.ts";
import type { Signer } from "../../database/actors.ts";
import { toActivity } from "./activity.rules.ts";
import { actorsIn, workEvent } from "./activity.schemas.ts";
import type { WorkEvent } from "./activity.schemas.ts";
import { commentRecords } from "./comments.repository.ts";
import type { TextLine } from "./comments.rules.ts";

/** What happened to the issues of one workspace. */
export function workEventRecords(tx: Transaction, workspaceId: string) {
  return {
    record: async (
      { id: actorId, runId }: Signer,
      issueId: string,
      event: WorkEvent,
      /** Its number among the news of the issue, for what can be news. */
      position: number | null = null,
    ) => {
      await tx.workEvent.createMany({
        data: { workspaceId, issueId, actorId, runId, position, ...event },
      });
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
