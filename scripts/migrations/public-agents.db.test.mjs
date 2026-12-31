import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import { databaseUrl, dropDatabase, runSql } from "../fresh-database.mts";

const MIGRATION = "20261228140000_public_agents";
const folder = resolve(import.meta.dirname, "../../packages/db/prisma/migrations");
const name = "runhall_test_public_agents_" + process.pid;
const url = databaseUrl(name);

const sqlOf = (migration) => readFileSync(resolve(folder, migration, "migration.sql"), "utf8");
const migrations = readdirSync(folder)
  .filter((entry) => /^\d/u.test(entry))
  .toSorted();

const [forma, mira, ana] = [randomUUID(), randomUUID(), randomUUID()];
// In the order the tests read them back.
const [hers, his] = [randomUUID(), randomUUID()].toSorted((one, other) => one.localeCompare(other));

const threadOf = (id, person) => `
  INSERT INTO "conversation" ("workspace_id", "id", "private_to", "started_by") VALUES ('${forma}', '${id}', '${person}', '${person}');
  INSERT INTO "run" ("workspace_id", "id", "conversation_id", "for_id") VALUES ('${forma}', '${id}', '${id}', '${person}');
  INSERT INTO "event" ("workspace_id", "conversation_id", "run_id", "position", "kind", "content") VALUES
    ('${forma}', '${id}', '${id}', 1, 'question', '{"text": "Why?"}'),
    ('${forma}', '${id}', '${id}', 2, 'step', '{"text": "Because."}'),
    ('${forma}', '${id}', '${id}', 3, 'message', '{"id": "${id}", "text": "And?"}'),
    ('${forma}', '${id}', '${id}', 4, 'continued', '{"id": "${id}", "text": null, "reason": "steps"}');
  INSERT INTO pgboss.job ("name", "data", "singleton_key") VALUES
    ('ask', '{"workspaceId": "${forma}", "userId": "${person}", "runId": "${id}", "claim": 0}', '${id}');`;

/** Each of two people has a thread with Ask, as every thread was before. */
const before = `
  BEGIN;
  INSERT INTO "user" ("id", "name", "email", "emailVerified", "updatedAt") VALUES
    ('${mira}', 'Mira', 'mira@example.test', true, now()), ('${ana}', 'Ana', 'ana@example.test', true, now());
  INSERT INTO "workspace" ("id", "name", "time_zone", "owner_id") VALUES ('${forma}', 'Forma', 'UTC', '${mira}');
  INSERT INTO "actor" ("workspace_id", "id", "kind", "user_id") VALUES
    ('${forma}', '${mira}', 'person', '${mira}'), ('${forma}', '${ana}', 'person', '${ana}');
  INSERT INTO "membership" ("workspace_id", "user_id", "role") VALUES
    ('${forma}', '${mira}', 'admin'), ('${forma}', '${ana}', 'member');
  ${threadOf(hers, mira)}
  ${threadOf(his, ana)}
  COMMIT;`;

beforeAll(async () => {
  await runSql(databaseUrl("postgres"), `CREATE DATABASE "${name}"`);
  const earlier = migrations.slice(0, migrations.indexOf(MIGRATION));
  await runSql(url, ...earlier.map(sqlOf), before, sqlOf(MIGRATION));
});
afterAll(() => dropDatabase(url));

const eventsOf = (thread, by) => [
  { thread, kind: "question", by },
  { thread, kind: "step", by: null },
  { thread, kind: "message", by },
  { thread, kind: "continued", by },
];

it("names the person on everything they said, and on nothing else", async () => {
  const said = await runSql(
    url,
    `SELECT "conversation_id" AS "thread", "kind", "content"->>'by' AS "by" FROM "event" ORDER BY 1, "position"`,
  );
  expect(said).toEqual([...eventsOf(hers, mira), ...eventsOf(his, ana)]);
});

it("points waiting jobs to their thread instead of a person", async () => {
  const jobs = await runSql(url, `SELECT "data" FROM pgboss.job ORDER BY "singleton_key"`);
  expect(jobs.map(({ data }) => data)).toEqual(
    [hers, his].map((id) => ({ workspaceId: forma, conversationId: id, runId: id, claim: 0 })),
  );
});

it("keeps every thread only for the person who asked", async () => {
  await expect(
    runSql(url, `SELECT "private_to" FROM "conversation" ORDER BY "id"`),
  ).resolves.toEqual([{ private_to: mira }, { private_to: ana }]);
});
