import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import { databaseUrl, dropDatabase, runSql } from "../fresh-database.mts";

const MIGRATION = "20261228120000_private_agents";
const folder = resolve(import.meta.dirname, "../../packages/db/prisma/migrations");
const name = "runhall_test_private_agents_" + process.pid;
const url = databaseUrl(name);

const sqlOf = (migration) => readFileSync(resolve(folder, migration, "migration.sql"), "utf8");
const migrations = readdirSync(folder)
  .filter((entry) => /^\d/u.test(entry))
  .toSorted();

const [forma, mira, ana, leo] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
const [page, thread] = [randomUUID(), randomUUID()];

/** Mira owns the workspace and Ana is in it. Leo wrote pages, trashed one and left. */
const before = `
  BEGIN;
  INSERT INTO "user" ("id", "name", "email", "emailVerified", "updatedAt") VALUES
    ('${mira}', 'Mira', 'mira@example.test', true, now()),
    ('${ana}', 'Ana', 'ana@example.test', true, now()),
    ('${leo}', 'Leo', 'leo@example.test', true, now());
  INSERT INTO "workspace" ("id", "name", "time_zone", "owner_id") VALUES ('${forma}', 'Forma', 'UTC', '${mira}');
  INSERT INTO "membership" ("workspace_id", "user_id", "role") VALUES
    ('${forma}', '${mira}', 'admin'), ('${forma}', '${ana}', 'member');
  INSERT INTO "page" ("workspace_id", "id", "access", "revision", "created_by") VALUES
    ('${forma}', '${forma}', 'everyone', 1, '${mira}'), ('${forma}', '${page}', 'everyone', 2, '${leo}');
  INSERT INTO "page_revision" ("workspace_id", "page_id", "number", "title", "body", "author_id") VALUES
    ('${forma}', '${forma}', 1, 'Home', '', '${mira}'),
    ('${forma}', '${page}', 1, 'Pay', 'Old', '${leo}'),
    ('${forma}', '${page}', 2, 'Pay', 'New', '${ana}');
  INSERT INTO "workspace_event" ("workspace_id", "actor_id", "kind", "detail") VALUES
    ('${forma}', '${mira}', 'workspace.created', '{}'), ('${forma}', '${leo}', 'page.trashed', '{}');
  INSERT INTO "conversation" ("workspace_id", "id", "user_id") VALUES ('${forma}', '${thread}', '${ana}');
  INSERT INTO "run" ("workspace_id", "id", "conversation_id") VALUES ('${forma}', '${thread}', '${thread}');
  COMMIT;`;

/** Who did what, through whichever table names them. */
const names = (person) => `
  SELECT 'page ' || t."id" AS "what", ${person("created_by")} AS "who" FROM "page" t
  UNION ALL SELECT 'version ' || t."page_id" || t."number", ${person("author_id")} FROM "page_revision" t
  UNION ALL SELECT 'event ' || t."id", ${person("actor_id")} FROM "workspace_event" t
  ORDER BY "what"`;
const byUser = names((column) => `(SELECT u."name" FROM "user" u WHERE u."id" = t."${column}")`);
const byActor = names(
  (column) => `(
    SELECT u."name" FROM "actor" a JOIN "user" u ON u."id" = a."user_id"
    WHERE a."workspace_id" = t."workspace_id" AND a."id" = t."${column}"
  )`,
);

let known;

beforeAll(async () => {
  await runSql(databaseUrl("postgres"), `CREATE DATABASE "${name}"`);
  const earlier = migrations.slice(0, migrations.indexOf(MIGRATION));
  await runSql(url, ...earlier.map(sqlOf), before);
  known = await runSql(url, byUser);
  await runSql(url, sqlOf(MIGRATION));
});
afterAll(() => dropDatabase(url));

it("keeps the name on every page, version and event, also of someone who left", async () => {
  expect(known.map(({ who }) => who).toSorted()).toEqual([
    "Ana",
    "Leo",
    "Leo",
    "Leo",
    "Mira",
    "Mira",
    "Mira",
  ]);
  await expect(runSql(url, byActor)).resolves.toEqual(known);
});

it("shows a new name everywhere, because names stay with the account", async () => {
  await runSql(url, `UPDATE "user" SET "name" = 'Leonie' WHERE "id" = '${leo}'`);
  const renamed = known.map((it) => (it.who === "Leo" ? { ...it, who: "Leonie" } : it));
  await expect(runSql(url, byActor)).resolves.toEqual(renamed);
});

it("keeps threads with the person who asked", async () => {
  await expect(
    runSql(
      url,
      `SELECT c."private_to", c."started_by", c."agent_id", r."for_id", r."agent_version"
       FROM "conversation" c JOIN "run" r ON r."conversation_id" = c."id"`,
    ),
  ).resolves.toEqual([
    { private_to: ana, started_by: ana, agent_id: null, for_id: ana, agent_version: null },
  ]);
});

it("still refuses to delete an account that wrote something, and deletes a workspace", async () => {
  const forget = `DELETE FROM "user" WHERE "id" = '${leo}'`;
  await expect(runSql(url, forget)).rejects.toThrow(/actor_user_id_fkey/u);
  await runSql(url, `DELETE FROM "workspace"`, forget);
  await expect(runSql(url, `SELECT 1 FROM "actor"`)).resolves.toEqual([]);
});
