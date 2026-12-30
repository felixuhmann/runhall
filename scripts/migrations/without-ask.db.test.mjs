import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import { databaseUrl, dropDatabase, runSql } from "../fresh-database.mts";

const MIGRATION = "20261229190000_without_ask";
const folder = resolve(import.meta.dirname, "../../packages/db/prisma/migrations");
const url = databaseUrl("runhall_test_without_ask_" + process.pid);

const sqlOf = (migration) => readFileSync(resolve(folder, migration, "migration.sql"), "utf8");
const migrations = readdirSync(folder)
  .filter((entry) => /^\d/u.test(entry))
  .toSorted();

const [forma, mira, payroll, skill, connection] = Array.from({ length: 5 }, () => randomUUID());
const elsewhere = randomUUID();
const [withAsk, followUp, withAgent] = Array.from({ length: 3 }, () => randomUUID());

/** A thread that has one of everything that hangs on it, with the same ID for its first run. */
const thread = (id, agent, word) => `
  INSERT INTO "conversation" ("workspace_id", "id", "private_to", "started_by", "agent_id", "agent_kind", "connection_id", "model")
    VALUES ('${forma}', '${id}', '${mira}', '${mira}', ${agent ? `'${agent}', 'private'` : "NULL, NULL"}, '${connection}', 'works');
  INSERT INTO "run" ("workspace_id", "id", "conversation_id", "for_id", "request_id", "agent_version")
    VALUES ('${forma}', '${id}', '${id}', '${mira}', '${id}', ${agent ? 1 : "NULL"});
  INSERT INTO "event" ("workspace_id", "conversation_id", "run_id", "position", "kind", "content", "words") VALUES
    ('${forma}', '${id}', '${id}', 1, 'question', '{"text": "${word}"}', '${word}'),
    ('${forma}', '${id}', '${id}', 2, 'step', '{"messages": []}', 'Because of ${word}');
  INSERT INTO "file" ("workspace_id", "id", "conversation_id", "name", "size", "content", "by")
    VALUES ('${forma}', gen_random_uuid(), '${id}', 'pay.csv', 1, 'x', '${mira}');
  INSERT INTO "recording" ("workspace_id", "id", "conversation_id", "user_id", "actions", "problem")
    VALUES ('${forma}', gen_random_uuid(), '${id}', '${mira}', '[]', 'model_failed');
  INSERT INTO "thread_read" ("workspace_id", "conversation_id", "user_id", "read_at")
    VALUES ('${forma}', '${id}', '${mira}', now());
  INSERT INTO "thread_owner" ("workspace_id", "conversation_id", "user_id")
    VALUES ('${forma}', '${id}', '${mira}');
  INSERT INTO "run_skill" ("workspace_id", "run_id", "skill_id", "version", "listed")
    VALUES ('${forma}', '${id}', '${skill}', 1, false);
  INSERT INTO pgboss.job (name, data) SELECT name,
    '{"workspaceId": "${forma}", "conversationId": "${id}", "runId": "${id}"}'::jsonb FROM pgboss.queue;`;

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
  INSERT INTO "skill" ("workspace_id", "id", "name", "version", "source", "created_by") VALUES ('${forma}', '${skill}', 'pay', 1, '{}', '${mira}');
  INSERT INTO "skill_version" ("workspace_id", "skill_id", "number", "name", "description", "body", "frontmatter", "reason", "created_by")
    VALUES ('${forma}', '${skill}', 1, 'pay', 'Pays', 'Pay', '{}', '', '${mira}');
  INSERT INTO "model_connection" ("workspace_id", "id", "name", "address") VALUES ('${forma}', '${connection}', 'Scripted', 'http://localhost');
  INSERT INTO "model" ("workspace_id", "connection_id", "name") VALUES ('${forma}', '${connection}', 'works');
  INSERT INTO "ask_model" ("workspace_id", "connection_id", "model") VALUES ('${forma}', '${connection}', 'works');
  INSERT INTO "model_usage" ("workspace_id", "month", "cost", "tokens") VALUES ('${forma}', '2026-12-01', 3, 75);
  INSERT INTO "workspace_event" ("workspace_id", "actor_id", "kind", "detail") VALUES ('${forma}', '${mira}', 'models.ask_model_picked', '{}');
  ${thread(withAsk, null, "ostrich")}
  INSERT INTO "run" ("workspace_id", "id", "conversation_id", "for_id", "request_id") VALUES ('${forma}', '${followUp}', '${withAsk}', '${mira}', '${followUp}');
  ${thread(withAgent, payroll, "zebra")}
  INSERT INTO pgboss.job (name, data) VALUES ('ask', '{"workspaceId": "${elsewhere}", "conversationId": "${withAsk}"}');
  INSERT INTO "word" ("workspace_id", "word") VALUES ('${forma}', 'ostrich'), ('${forma}', 'zebra'), ('${forma}', 'because');
  COMMIT;`;

/** How many rows of each table hold this text anywhere. Tables without one are left out. */
async function rowsWith(text) {
  const tables = await runSql(
    url,
    `SELECT format('%I.%I', schemaname, tablename) AS name FROM pg_tables
      WHERE schemaname IN ('public', 'pgboss') AND tablename <> 'job_common'`,
  );
  const [counts] = await runSql(
    url,
    `SELECT ${tables
      .map(
        ({ name }, index) =>
          `(SELECT count(*)::int FROM ${name} t WHERE t::text LIKE '%${text}%') AS "${index}"`,
      )
      .join(", ")}`,
  );
  return Object.fromEntries(
    tables.flatMap(({ name }, index) => (counts[index] ? [[name, counts[index]]] : [])),
  );
}

const found = {};

beforeAll(async () => {
  await runSql(databaseUrl("postgres"), `CREATE DATABASE "${new URL(url).pathname.slice(1)}"`);
  const earlier = migrations.slice(0, migrations.indexOf(MIGRATION));
  await runSql(url, ...earlier.map(sqlOf), before);
  found.ask = await rowsWith(withAsk);
  found.agent = await rowsWith(withAgent);
  await runSql(url, sqlOf(MIGRATION));
});
afterAll(() => dropDatabase(url));

it("deletes the threads with Ask and everything in them", async () => {
  expect(Object.keys(found.ask).toSorted()).toEqual([
    "pgboss.job",
    "public.conversation",
    "public.event",
    "public.file",
    "public.passage",
    "public.recording",
    "public.run",
    "public.run_skill",
    "public.thread_owner",
    "public.thread_read",
  ]);
  for (const gone of [followUp, "ostrich"]) {
    await expect(rowsWith(gone)).resolves.toEqual({});
  }
  // The browser chooses the ID of a thread, so another workspace can have the same one.
  await expect(rowsWith(withAsk)).resolves.toEqual({ "pgboss.job": 1 });
  await expect(rowsWith(elsewhere)).resolves.toEqual({ "pgboss.job": 1 });
});

it("keeps the threads with an agent as they are, and what the models used", async () => {
  // Of the jobs with the ID of the other thread, one is from another workspace.
  const jobs = found.ask["pgboss.job"] - 1;
  expect(found.agent).toEqual({ ...found.ask, "public.run": 1, "pgboss.job": jobs });
  await expect(rowsWith(withAgent)).resolves.toEqual(found.agent);
  await expect(runSql(url, `SELECT "word" FROM "word" ORDER BY "word"`)).resolves.toEqual([
    { word: "because" },
    { word: "zebra" },
  ]);
  await expect(runSql(url, `SELECT "cost", "tokens" FROM "model_usage"`)).resolves.toEqual([
    { cost: 3, tokens: 75 },
  ]);
});

it("takes no thread without an agent and no run without its version any more", async () => {
  for (const change of [
    `UPDATE "conversation" SET "agent_id" = NULL, "agent_kind" = NULL`,
    `UPDATE "conversation" SET "agent_kind" = NULL`,
    `UPDATE "run" SET "agent_version" = NULL`,
  ]) {
    await expect(runSql(url, change)).rejects.toThrow(/violates not-null constraint/u);
  }
});

it("keeps the default model under its new name", async () => {
  await expect(runSql(url, `SELECT * FROM "default_model"`)).resolves.toEqual([
    { workspace_id: forma, connection_id: connection, model: "works" },
  ]);
  await expect(runSql(url, `SELECT "kind" FROM "workspace_event"`)).resolves.toEqual([
    { kind: "models.default_model_picked" },
  ]);
});
