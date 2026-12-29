import { Prisma } from "@company/db";
import type { Transaction } from "@company/db";
import { namedIn } from "../domain/issue.ts";
import type { FoundSales } from "../domain/search.ts";
import { namesOf } from "./actor-records.ts";
import { closeToBest, foundIn, LEAST_OF_BEST, ranked, rankedBy } from "./passages.ts";
import type { Wanted } from "./passages.ts";

/** One that was found, with the passage that fits best and the words of it that were looked for. */
type Row = Omit<FoundSales, "snippet"> & { text: string; found: Array<string> };

const company = Prisma.sql`(
  SELECT json_build_object('id', c."id", 'name', c."name") FROM "company" c
  WHERE c."workspace_id" = it."workspace_id" AND c."id" = it."company_id" AND c."trashed_at" IS NULL
)`;
/** Each kind with its table, the column of its passages, and the company that it belongs to. */
const kinds = [
  { kind: "company", table: Prisma.sql`"company"`, of: "company_id", ofCompany: Prisma.sql`NULL` },
  { kind: "contact", table: Prisma.sql`"contact"`, of: "contact_id", ofCompany: company },
  { kind: "deal", table: Prisma.sql`"deal"`, of: "deal_id", ofCompany: company },
] as const;

/** Finds companies, contacts and deals. Everyone in the workspace sees all of them. */
export function salesSearchRecords(tx: Transaction, workspaceId: string) {
  return {
    /**
     * Up to `limit` of each kind, the best match first and none in Trash. The passage can be of a
     * comment, call, meeting or email, where the people it names have the names of now. What fits far
     * worse than the best of any kind is left out, because short texts mean a little of everything.
     */
    find: async (wanted: Wanted, limit: number) => {
      const all: Array<Row> = [];
      for (const { kind, table, of, ofCompany } of kinds) {
        const rows = await rankedBy(
          tx,
          () => tx.$queryRaw<Array<Omit<Row, "kind">>>`
          WITH ${ranked(wanted, {
            seen: Prisma.sql`SELECT "id" FROM ${table}
              WHERE "workspace_id" = ${workspaceId}::uuid AND "trashed_at" IS NULL`,
            of,
          })}
          SELECT it."id", it."name", ${ofCompany} AS "company", p."text", ${foundIn} AS "found", best."fit"
          FROM best
          JOIN ${table} it ON it."workspace_id" = ${workspaceId}::uuid AND it."id" = best."owner"
          JOIN "passage" p ON p."workspace_id" = ${workspaceId}::uuid AND p."id" = best."passage"
          WHERE ${closeToBest(Prisma.sql`best`)}
          ORDER BY best."fit" DESC, it."id" LIMIT ${limit}`,
        );
        all.push(...rows.map((row) => ({ kind, ...row })));
      }
      const least = Math.min(1, Math.max(0, ...all.map(({ fit }) => fit))) * LEAST_OF_BEST;
      const rows = all.filter(({ fit }) => fit >= least);
      const nameOf = await namesOf(
        tx,
        workspaceId,
        rows.flatMap(({ text }) => namedIn({ body: text })).map(({ id }) => id),
      );
      return { rows, nameOf };
    },
  };
}
