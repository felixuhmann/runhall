import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { issueViewSettings } from "../../packages/shared/src/index.ts";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import { databaseUrl, dropDatabase, runSql } from "../fresh-database.mts";

const MIGRATION = "20261231210000_customer_of_work";
const folder = resolve(import.meta.dirname, "../../packages/db/prisma/migrations");
const name = "runhall_test_customer_of_work_" + process.pid;
const url = databaseUrl(name);

const sqlOf = (migration) => readFileSync(resolve(folder, migration, "migration.sql"), "utf8");
const migrations = readdirSync(folder)
  .filter((entry) => /^\d/u.test(entry))
  .toSorted();

const [forma, mira, view, project, objective, northstar] = Array.from({ length: 6 }, () =>
  randomUUID(),
);
/** As a view was stored before a filter could ask for a customer or a deal. */
const settings = {
  view: "active",
  status: ["todo"],
  priority: ["high"],
  assignee: ["me"],
  agent: [],
  label: [],
  project: [project],
  due: ["week"],
  group: "project",
  order: "due",
  layout: "board",
};

const before = `
  BEGIN;
  INSERT INTO "user" ("id", "name", "email", "emailVerified", "updatedAt") VALUES
    ('${mira}', 'Mira', 'mira@example.test', true, now());
  INSERT INTO "workspace" ("id", "name", "time_zone", "issue_prefix", "owner_id")
    VALUES ('${forma}', 'Forma', 'UTC', 'FOR', '${mira}');
  INSERT INTO "actor" ("workspace_id", "id", "kind", "user_id") VALUES ('${forma}', '${mira}', 'person', '${mira}');
  INSERT INTO "membership" ("workspace_id", "user_id", "role") VALUES ('${forma}', '${mira}', 'admin');
  INSERT INTO "saved_view" ("workspace_id", "id", "name", "settings", "revision") VALUES
    ('${forma}', '${view}', 'Urgent', '${JSON.stringify(settings)}', 3);
  INSERT INTO "project" ("workspace_id", "id", "kind", "name", "status") VALUES
    ('${forma}', '${project}', 'project', 'Pilot', 'backlog'),
    ('${forma}', '${objective}', 'objective', 'Ten teams', 'in_progress');
  INSERT INTO "company" ("workspace_id", "id", "name", "relationship") VALUES
    ('${forma}', '${northstar}', 'Northstar', 'customer');
  COMMIT;`;

beforeAll(async () => {
  await runSql(databaseUrl("postgres"), `CREATE DATABASE "${name}"`);
  const at = migrations.indexOf(MIGRATION);
  const [earlier, others] = [migrations.slice(0, at), migrations.slice(at)];
  await runSql(url, ...earlier.map(sqlOf), before, ...others.map(sqlOf));
});
afterAll(() => dropDatabase(url));

it("keeps what a saved view asks for, and lets it ask for a customer and a deal", async () => {
  const [stored] = await runSql(url, `SELECT "settings", "revision" FROM "saved_view"`);
  expect(stored).toEqual({ settings: { ...settings, customer: [], deal: [] }, revision: 3 });
  expect(issueViewSettings.parse(stored.settings)).toEqual(stored.settings);
});

const give = (id) =>
  runSql(url, `UPDATE "project" SET "company_id" = '${northstar}' WHERE "id" = '${id}'`);

it("gives a customer to a project, and never to an objective", async () => {
  await give(project);
  await expect(give(objective)).rejects.toThrow("project_customer");
});

it("leaves the work in its place when the company is deleted for good", async () => {
  await runSql(url, `DELETE FROM "company"`);
  await expect(
    runSql(url, `SELECT "workspace_id", "company_id" FROM "project" WHERE "id" = '${project}'`),
  ).resolves.toEqual([{ workspace_id: forma, company_id: null }]);
});
