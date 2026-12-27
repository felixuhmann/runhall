import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import { databaseUrl, dropDatabase, runSql } from "./fresh-database.mjs";

const MIGRATION = "20261230200000_provider_budgets";
const folder = resolve(import.meta.dirname, "../packages/db/prisma/migrations");
const url = databaseUrl("runhall_test_provider_budgets_" + process.pid);

const sqlOf = (migration) => readFileSync(resolve(folder, migration, "migration.sql"), "utf8");
const migrations = readdirSync(folder)
  .filter((entry) => /^\d/u.test(entry))
  .toSorted();

const [forma, mira, payroll, connection] = Array.from({ length: 4 }, () => randomUUID());
const [onHosted, onRemoved, failed] = Array.from({ length: 3 }, () => randomUUID());

const thread = (id, reason, model) => `
  INSERT INTO "conversation" ("workspace_id", "id", "private_to", "started_by", "agent_id", "agent_kind", "connection_id", "model")
    VALUES ('${forma}', '${id}', '${mira}', '${mira}', '${payroll}', 'private', ${model});
  INSERT INTO "run" ("workspace_id", "id", "conversation_id", "for_id", "request_id", "agent_version", "status", "reason", "paused_at")
    VALUES ('${forma}', '${id}', '${id}', '${mira}', '${id}', 1, 'paused', '${reason}', now());
  INSERT INTO "event" ("workspace_id", "conversation_id", "run_id", "position", "kind", "content", "words") VALUES
    ('${forma}', '${id}', '${id}', 1, 'question', '{"text": "Pay"}', 'Pay'),
    ('${forma}', '${id}', '${id}', 2, 'continued', '{"text": null, "reason": "${reason}"}', ''),
    ('${forma}', '${id}', '${id}', 3, 'results', '{"waiting": [{"title": "One", "reason": "request"}, {"title": "Two", "reason": "${reason}"}]}', '');
  INSERT INTO "task" ("workspace_id", "id", "caller_conversation_id", "caller_run_id", "step", "conversation_id", "agent_id", "title", "state", "waiting_for", "waiting_agent_id", "hand_offs")
    VALUES ('${forma}', '${id}', '${id}', '${id}', 1, '${id}', '${payroll}', 'Pay', 'waiting', '${reason}', '${payroll}', 0);
  INSERT INTO "recording" ("workspace_id", "id", "conversation_id", "user_id", "actions", "problem")
    VALUES ('${forma}', gen_random_uuid(), '${id}', '${mira}', '[]', '${reason}');`;

const before = `
  BEGIN;
  INSERT INTO "user" ("id", "name", "email", "emailVerified", "updatedAt") VALUES ('${mira}', 'Mira', 'mira@example.test', true, now());
  INSERT INTO "workspace" ("id", "name", "time_zone", "owner_id") VALUES ('${forma}', 'Forma', 'UTC', '${mira}');
  INSERT INTO "actor" ("workspace_id", "id", "kind", "user_id") VALUES ('${forma}', '${mira}', 'person', '${mira}');
  INSERT INTO "actor" ("workspace_id", "id", "kind", "name", "face") VALUES ('${forma}', '${payroll}', 'agent', 'Payroll', '🧮');
  INSERT INTO "membership" ("workspace_id", "user_id", "role") VALUES ('${forma}', '${mira}', 'admin');
  INSERT INTO "agent" ("workspace_id", "id", "kind", "created_by", "version") VALUES ('${forma}', '${payroll}', 'private', '${mira}', 1);
  INSERT INTO "agent_version" ("workspace_id", "agent_id", "number", "instructions", "created_by", "skill_ids", "tools")
    VALUES ('${forma}', '${payroll}', 1, 'Pay', '${mira}', '{}', '[]');
  INSERT INTO "model_connection" ("workspace_id", "id", "name", "address") VALUES ('${forma}', '${connection}', 'Hosted', 'http://localhost');
  INSERT INTO "model" ("workspace_id", "connection_id", "name") VALUES ('${forma}', '${connection}', 'works');
  INSERT INTO "budget" ("workspace_id", "unit", "amount") VALUES ('${forma}', 'usd', 1);
  INSERT INTO "model_usage" ("workspace_id", "month", "cost", "tokens") VALUES ('${forma}', '2026-12-01', 3, 75);
  ${thread(onHosted, "budget_used_up", `'${connection}', 'works'`)}
  ${thread(onRemoved, "budget_used_up", "NULL, NULL")}
  ${thread(failed, "model_failed", `'${connection}', 'works'`)}
  COMMIT;`;

beforeAll(async () => {
  await runSql(databaseUrl("postgres"), `CREATE DATABASE "${new URL(url).pathname.slice(1)}"`);
  const earlier = migrations.slice(0, migrations.indexOf(MIGRATION));
  await runSql(url, ...earlier.map(sqlOf), before, sqlOf(MIGRATION));
});
afterAll(() => dropDatabase(url));

it.each([
  ["the provider of its thread", onHosted, { kind: "budget_used_up", provider: "Hosted" }],
  ["a removed one", onRemoved, { kind: "budget_used_up", provider: "A removed provider" }],
  ["no provider for another reason", failed, "model_failed"],
])("says that what waits is waiting for %s", async (_, id, reason) => {
  const of = `WHERE "conversation_id" = '${id}'`;
  await expect(runSql(url, `SELECT "reason" FROM "run" ${of}`)).resolves.toEqual([{ reason }]);
  await expect(runSql(url, `SELECT "waiting_for" FROM "task" ${of}`)).resolves.toEqual([
    { waiting_for: reason },
  ]);
  await expect(runSql(url, `SELECT "problem" FROM "recording" ${of}`)).resolves.toEqual([
    { problem: reason },
  ]);
  await expect(
    runSql(url, `SELECT "content" FROM "event" ${of} AND "position" > 1 ORDER BY "position"`),
  ).resolves.toEqual([
    { content: { text: null, reason } },
    {
      content: {
        waiting: [
          { title: "One", reason: "request" },
          { title: "Two", reason },
        ],
      },
    },
  ]);
});

it("starts without a budget and with nothing used", async () => {
  await expect(
    runSql(url, `SELECT "budget_unit", "budget_amount" FROM "model_connection"`),
  ).resolves.toEqual([{ budget_unit: null, budget_amount: null }]);
  await expect(runSql(url, `SELECT 1 FROM "model_usage"`)).resolves.toEqual([]);
  await expect(runSql(url, `SELECT to_regclass('budget') AS "table"`)).resolves.toEqual([
    { table: null },
  ]);
});
