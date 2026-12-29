import { Prisma } from "@company/db";
import type { Transaction } from "@company/db";
import type { ChoiceRow, FieldKind, FieldRow, StoredValue } from "../domain/sales-field.ts";
import type { Signer } from "./actor-records.ts";
import { purgeExpired } from "./sales-records.ts";

/** The value `v` as JSON, with this for a choice. */
const valueWith = (choice: Prisma.Sql) => Prisma.sql`CASE
  WHEN v."text" IS NOT NULL THEN to_jsonb(v."text")
  WHEN v."number" IS NOT NULL THEN to_jsonb(v."number")
  WHEN v."day" IS NOT NULL THEN to_jsonb(to_char(v."day", 'YYYY-MM-DD'))
  ELSE to_jsonb(${choice}) END`;
const idOf = (kind: FieldKind) => Prisma.raw(`"${kind}_id"`);

/** The values of the row with this alias by the ID of their field, for a query of such rows. */
export const fieldsOf = (kind: FieldKind, alias: string) => {
  const row = Prisma.raw(alias);
  return Prisma.sql`(
    SELECT coalesce(jsonb_object_agg(v."field_id", ${valueWith(Prisma.sql`v."choice_id"`)}), '{}')
    FROM "sales_field_value" v
    WHERE v."workspace_id" = ${row}."workspace_id" AND v.${idOf(kind)} = ${row}."id"
  )`;
};

/** What the team wants to know about companies, contacts and deals. Whoever writes needs the workspace alone. */
export function salesFieldRecords(tx: Transaction, workspaceId: string) {
  const addChoice = async (fieldId: string, { id, name }: ChoiceRow) => {
    await tx.$executeRaw`
      INSERT INTO "sales_field_choice" ("workspace_id", "id", "field_id", "name", "position")
      SELECT ${workspaceId}::uuid, ${id}::uuid, ${fieldId}::uuid, ${name}, coalesce(max("position") + 1, 0)
      FROM "sales_field_choice"
      WHERE "workspace_id" = ${workspaceId}::uuid AND "field_id" = ${fieldId}::uuid`;
  };
  const order = async (table: "sales_field" | "sales_field_choice", ids: Array<string>) => {
    await tx.$executeRaw`
      UPDATE ${Prisma.raw(`"${table}"`)} t SET "position" = o."position"
      FROM unnest(${ids}::uuid[]) WITH ORDINALITY AS o ("id", "position")
      WHERE t."workspace_id" = ${workspaceId}::uuid AND t."id" = o."id"`;
  };
  /** The values of this field, or only those with this choice, on what is not in Trash. */
  const usesOf = ({ id, kind }: FieldRow, choice: ChoiceRow | null) => Prisma.sql`
    FROM "sales_field_value" v
    JOIN ${Prisma.raw(`"${kind}"`)} t ON t."workspace_id" = v."workspace_id" AND t."id" = v.${idOf(kind)}
    LEFT JOIN "sales_field_choice" c ON c."workspace_id" = v."workspace_id" AND c."id" = v."choice_id"
    WHERE v."workspace_id" = ${workspaceId}::uuid AND v."field_id" = ${id}::uuid
      AND t."trashed_at" IS NULL ${choice ? Prisma.sql`AND c."id" = ${choice.id}::uuid` : Prisma.empty}`;
  return {
    /** From the first to the last of each kind. */
    all: () => tx.$queryRaw<Array<FieldRow>>`
      SELECT f."id", f."kind"::text AS "kind", f."name", f."type"::text AS "type", (
        SELECT coalesce(json_agg(
          json_build_object('id', c."id", 'name', c."name") ORDER BY c."position", c."id"
        ), '[]') FROM "sales_field_choice" c
        WHERE c."workspace_id" = f."workspace_id" AND c."field_id" = f."id"
      ) AS "choices"
      FROM "sales_field" f WHERE f."workspace_id" = ${workspaceId}::uuid
      ORDER BY f."kind", f."position", f."id"`,

    /** After the others of its kind. */
    add: async ({ id, kind, name, type, choices }: FieldRow) => {
      await tx.$executeRaw`
        INSERT INTO "sales_field" ("workspace_id", "id", "kind", "name", "type", "position")
        SELECT ${workspaceId}::uuid, ${id}::uuid, ${kind}::"sales_kind", ${name},
          ${type}::"sales_field_type", coalesce(max("position") + 1, 0)
        FROM "sales_field"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "kind" = ${kind}::"sales_kind"`;
      for (const choice of choices) {
        await addChoice(id, choice);
      }
    },
    rename: async (id: string, name: string) => {
      await tx.salesField.updateMany({ where: { workspaceId, id }, data: { name } });
    },
    order: (ids: Array<string>) => order("sales_field", ids),

    /** After the others of its field. */
    addChoice,
    renameChoice: async (id: string, name: string) => {
      await tx.salesFieldChoice.updateMany({ where: { workspaceId, id }, data: { name } });
    },
    orderChoices: (ids: Array<string>) => order("sales_field_choice", ids),

    /** How many use it that are not in Trash. */
    useCount: async (field: FieldRow, choice: ChoiceRow | null) => {
      const [{ count }] = await tx.$queryRaw<[{ count: number }]>`
        SELECT count(*)::int AS "count" ${usesOf(field, choice)}`;
      return count;
    },

    /** The field with all its values, or only this choice of it. What is not in Trash says so. */
    remove: async ({ id: actorId, runId }: Signer, field: FieldRow, choice: ChoiceRow | null) => {
      const { id, name, type, kind } = field;
      await purgeExpired(tx, workspaceId);
      await tx.$executeRaw`
        INSERT INTO "work_event" ("workspace_id", ${idOf(kind)}, "actor_id", "run_id", "kind", "detail")
        SELECT ${workspaceId}::uuid, t."id", ${actorId}::uuid, ${runId}::uuid, 'field', jsonb_build_object(
          'field', ${JSON.stringify({ id, name, type })}::jsonb,
          'from', ${valueWith(Prisma.sql`c."name"`)}, 'to', NULL
        ) ${usesOf(field, choice)}`;
      await (choice
        ? tx.salesFieldChoice.deleteMany({ where: { workspaceId, id: choice.id } })
        : tx.salesField.deleteMany({ where: { workspaceId, id } }));
    },

    /** Null takes the value away. */
    set: async (
      ofId: string,
      { id: fieldId, kind, type }: Pick<FieldRow, "id" | "kind" | "type">,
      value: StoredValue | null,
    ) => {
      const of = { workspaceId, fieldId, [`${kind}Id`]: ofId };
      await tx.salesFieldValue.deleteMany({ where: of });
      if (value !== null) {
        await tx.salesFieldValue.createMany({
          data: {
            ...of,
            ...(type === "number" && { number: Number(value) }),
            ...(type === "text" && { text: String(value) }),
            ...(type === "date" && { day: new Date(value) }),
            ...(type === "choice" && { choiceId: String(value) }),
          },
        });
      }
    },
  };
}
