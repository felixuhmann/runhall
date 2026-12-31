import type { Transaction } from "@company/db";
import { current, short } from "./issues.repository.ts";
import type { SummaryRow } from "./issues.repository.ts";
import { sideAt } from "./relations.rules.ts";
import type { Relation } from "./relations.rules.ts";

/** How the issues of one workspace belong together. */
export function relationRecords(tx: Transaction, workspaceId: string) {
  return {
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
    list: async (number: number) => {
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
  };
}
