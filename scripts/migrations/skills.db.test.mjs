import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import { databaseUrl, dropDatabase, runSql } from "../fresh-database.mts";

const MIGRATION = "20261229105000_skills";
const folder = resolve(import.meta.dirname, "../../packages/db/prisma/migrations");
const name = "runhall_test_skills_" + process.pid;
const url = databaseUrl(name);

const sqlOf = (migration) => readFileSync(resolve(folder, migration, "migration.sql"), "utf8");
const migrations = readdirSync(folder)
  .filter((entry) => /^\d/u.test(entry))
  .toSorted();

const [forma, mira, helper, run] = Array.from({ length: 4 }, () => randomUUID());

/** An agent and a thread from before there were skills. */
const before = `
  BEGIN;
  INSERT INTO "user" ("id", "name", "email", "emailVerified", "updatedAt") VALUES
    ('${mira}', 'Mira', 'mira@example.test', true, now());
  INSERT INTO "workspace" ("id", "name", "time_zone", "owner_id") VALUES ('${forma}', 'Forma', 'UTC', '${mira}');
  INSERT INTO "actor" ("workspace_id", "id", "kind", "user_id") VALUES ('${forma}', '${mira}', 'person', '${mira}');
  INSERT INTO "actor" ("workspace_id", "id", "kind", "name", "face") VALUES ('${forma}', '${helper}', 'agent', 'Helper', '🛟');
  INSERT INTO "membership" ("workspace_id", "user_id", "role") VALUES ('${forma}', '${mira}', 'admin');
  INSERT INTO "agent" ("workspace_id", "id", "kind", "created_by", "version") VALUES ('${forma}', '${helper}', 'private', '${mira}', 1);
  INSERT INTO "agent_version" ("workspace_id", "agent_id", "number", "instructions", "created_by") VALUES ('${forma}', '${helper}', 1, 'Help', '${mira}');
  INSERT INTO "conversation" ("workspace_id", "id", "private_to", "started_by") VALUES ('${forma}', '${run}', '${mira}', '${mira}');
  INSERT INTO "run" ("workspace_id", "id", "conversation_id", "request_id", "for_id") VALUES ('${forma}', '${run}', '${run}', '${run}', '${mira}');
  INSERT INTO "event" ("workspace_id", "conversation_id", "run_id", "position", "kind", "content", "words") VALUES
    ('${forma}', '${run}', '${run}', 1, 'question', '{"text": "Why?"}', 'Why?'),
    ('${forma}', '${run}', '${run}', 2, 'step', '{"text": "Because."}', 'Because.'),
    ('${forma}', '${run}', '${run}', 3, 'message', '{"text": "And?"}', 'And?'),
    ('${forma}', '${run}', '${run}', 4, 'note', '{"text": "Look"}', 'Look'),
    ('${forma}', '${run}', '${run}', 5, 'continued', '{"text": null}', '');
  COMMIT;`;

beforeAll(async () => {
  await runSql(databaseUrl("postgres"), `CREATE DATABASE "${name}"`);
  const earlier = migrations.slice(0, migrations.indexOf(MIGRATION));
  await runSql(url, ...earlier.map(sqlOf), before, sqlOf(MIGRATION));
});
afterAll(() => dropDatabase(url));

it("says that nothing a person said before started a skill", async () => {
  const said = await runSql(
    url,
    `SELECT "kind", "content"->'skills' AS "skills" FROM "event" ORDER BY "position"`,
  );
  expect(said).toEqual([
    { kind: "question", skills: [] },
    { kind: "step", skills: null },
    { kind: "message", skills: [] },
    { kind: "note", skills: null },
    { kind: "continued", skills: [] },
  ]);
});

it("still finds what was written before", async () => {
  const query = "SELECT place FROM events_with(to_tsquery('simple', 'because'))";
  const scope = `SELECT set_config('app.workspace_id', '${forma}', false)`;
  await expect(runSql(url, scope, query)).resolves.toEqual([{ place: 2 }]);
});

it("switches no skill on for an agent that was there", async () => {
  await expect(runSql(url, `SELECT "skill_ids" FROM "agent_version"`)).resolves.toEqual([
    { skill_ids: [] },
  ]);
});
