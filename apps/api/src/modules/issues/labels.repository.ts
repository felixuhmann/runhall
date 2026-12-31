import type { Transaction } from "@company/db";

export function labelRecords(tx: Transaction, workspaceId: string) {
  return {
    all: () => tx.$queryRaw<Array<{ id: string; name: string }>>`
      SELECT "id"::text, "name" FROM "label"
      WHERE "workspace_id" = ${workspaceId}::uuid ORDER BY lower("name"), "id"`,

    /** With the same ID or name there is one already, and it stays as it is. */
    create: async (id: string, name: string) => {
      await tx.$executeRaw`
        INSERT INTO "label" ("workspace_id", "id", "name")
        VALUES (${workspaceId}::uuid, ${id}::uuid, ${name}) ON CONFLICT DO NOTHING`;
      const [label] = await tx.$queryRaw<[{ id: string; name: string }]>`
        SELECT "id"::text, "name" FROM "label"
        WHERE "workspace_id" = ${workspaceId}::uuid
          AND ("id" = ${id}::uuid OR lower("name") = lower(${name}))
        ORDER BY "id" = ${id}::uuid DESC`;
      return label;
    },

    /** Whether another label has this name, as the index compares names. */
    isTaken: async (id: string, name: string) => {
      const [{ isTaken }] = await tx.$queryRaw<[{ isTaken: boolean }]>`
        SELECT EXISTS (
          SELECT 1 FROM "label" WHERE "workspace_id" = ${workspaceId}::uuid
            AND "id" <> ${id}::uuid AND lower("name") = lower(${name})
        ) AS "isTaken"`;
      return isTaken;
    },

    /** Returns false when it is gone. */
    rename: async (id: string, name: string) =>
      (await tx.label.updateMany({ where: { workspaceId, id }, data: { name } })).count > 0,

    putOn: async (issueId: string, labelId: string) => {
      await tx.issueLabel.createMany({ data: { workspaceId, issueId, labelId } });
    },

    takeOff: async (issueId: string, labelId: string) => {
      await tx.issueLabel.deleteMany({ where: { workspaceId, issueId, labelId } });
    },

    /**
     * Says on every issue, company and deal that has the label and is not in Trash that the acting person
     * removed it. Returns the IDs of these issues.
     */
    recordRemoval: async (label: { id: string; name: string }) => {
      const detail = JSON.stringify({ label, added: false });
      const rows = await tx.$queryRaw<Array<{ issueId: string }>>`
        INSERT INTO "work_event" ("workspace_id", "issue_id", "actor_id", "kind", "detail")
        SELECT i."workspace_id", i."id", scope_actor(), 'label', ${detail}::jsonb
        FROM "issue_label" il
        JOIN "issue" i ON i."workspace_id" = il."workspace_id" AND i."id" = il."issue_id"
        WHERE il."workspace_id" = ${workspaceId}::uuid AND il."label_id" = ${label.id}::uuid
          AND i."trashed_at" IS NULL
        RETURNING "issue_id"::text AS "issueId"`;
      await tx.$executeRaw`
        INSERT INTO "work_event" ("workspace_id", "company_id", "actor_id", "kind", "detail")
        SELECT c."workspace_id", c."id", scope_actor(), 'label', ${detail}::jsonb
        FROM "company_label" cl
        JOIN "company" c ON c."workspace_id" = cl."workspace_id" AND c."id" = cl."company_id"
        WHERE cl."workspace_id" = ${workspaceId}::uuid AND cl."label_id" = ${label.id}::uuid
          AND c."trashed_at" IS NULL`;
      await tx.$executeRaw`
        INSERT INTO "work_event" ("workspace_id", "deal_id", "actor_id", "kind", "detail")
        SELECT d."workspace_id", d."id", scope_actor(), 'label', ${detail}::jsonb
        FROM "deal_label" dl
        JOIN "deal" d ON d."workspace_id" = dl."workspace_id" AND d."id" = dl."deal_id"
        WHERE dl."workspace_id" = ${workspaceId}::uuid AND dl."label_id" = ${label.id}::uuid
          AND d."trashed_at" IS NULL`;
      return rows.map(({ issueId }) => issueId);
    },

    /** Also takes it off the issues, companies and deals that still have it. */
    remove: async (id: string) => {
      await tx.label.deleteMany({ where: { workspaceId, id } });
    },
  };
}
