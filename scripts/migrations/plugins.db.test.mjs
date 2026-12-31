import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import { databaseUrl, dropDatabase, runSql } from "../fresh-database.mts";

const RENAMED = "20261230100000_mcp_servers";
const RECORDS = "20261230101000_plugin_records";
const SOURCES = "20261230101500_version_sources";
const folder = resolve(import.meta.dirname, "../../packages/db/prisma/migrations");
const name = "runhall_test_plugins_" + process.pid;
const url = databaseUrl(name);

const sqlOf = (migration) => readFileSync(resolve(folder, migration, "migration.sql"), "utf8");
const migrations = readdirSync(folder)
  .filter((entry) => /^\d/u.test(entry))
  .toSorted();

const [forma, mira] = Array.from({ length: 2 }, () => randomUUID());
const server = (title, plugin, origin) =>
  `('${forma}', '${randomUUID()}', 'sealed', '${title}', 'https://${title}.example', ${plugin}, ${origin})`;
const uploaded = (plugin, path, hash) =>
  JSON.stringify({ kind: "uploaded", plugin: plugin && { name: plugin, path, hash } });
const fromUpload = (hash) => ({ kind: "uploaded", hash });
/** `commits` has one for each version, or null for one that did not come from GitHub. */
const skill = (title, source, { isMine = false, isArchived = false, commits = [null] } = {}) => {
  const id = randomUUID();
  return `
    INSERT INTO "skill" ("workspace_id", "id", "user_id", "name", "version", "source", "created_by", "archived_at") VALUES
      ('${forma}', '${id}', ${isMine ? `'${mira}'` : "NULL"}, '${title}', ${commits.length}, '${source}', '${mira}', ${isArchived ? "now()" : "NULL"});
    INSERT INTO "skill_version" ("workspace_id", "skill_id", "number", "name", "description", "body", "frontmatter", "reason", "commit", "created_by") VALUES
      ${commits.map((commit, at) => `('${forma}', '${id}', ${at + 1}, '${title}', 'Text', 'Text', '{}', '', ${commit ? `'${commit}'` : "NULL"}, '${mira}')`).join()};`;
};
const github = {
  kind: "github",
  hash: "h",
  owner: "acme",
  repo: "post",
  ref: "HEAD",
  path: "tools/skills/stamps",
  checkedAt: "2026-12-20T10:00:00.000Z",
  latest: "c3",
};

/** Servers and skills from when each carried the name of its plugin itself. */
const before = `
  BEGIN;
  INSERT INTO "user" ("id", "name", "email", "emailVerified", "updatedAt") VALUES
    ('${mira}', 'Mira', 'mira@example.test', true, now());
  INSERT INTO "workspace" ("id", "name", "time_zone", "owner_id") VALUES ('${forma}', 'Forma', 'UTC', '${mira}');
  INSERT INTO "actor" ("workspace_id", "id", "kind", "user_id") VALUES ('${forma}', '${mira}', 'person', '${mira}');
  INSERT INTO "membership" ("workspace_id", "user_id", "role") VALUES ('${forma}', '${mira}', 'admin');
  INSERT INTO tool_server (workspace_id, id, headers, name, address, plugin, origin) VALUES
    ${server("mail", "'post'", "'acme/post/tools'")},
    ${server("parcels", "'post'", "'acme/post/tools'")},
    ${server("books", "'ledger'", "'Upload'")},
    ${server("alone", "NULL", "NULL")};
  ${skill("letters", uploaded("post", "skills/letters", "a"), { commits: [null, null] })}
  ${skill("letters-old", uploaded("post", "skills/letters", "b"), { isArchived: true })}
  ${skill("stamps", JSON.stringify(github), { commits: ["c1", "c2"] })}
  ${skill("ours", JSON.stringify({ kind: "written" }))}
  ${skill("diary", uploaded("notes", "skills/diary", "c"), { isMine: true })}
  ${skill("single", uploaded(null))}
  COMMIT;`;

beforeAll(async () => {
  await runSql(databaseUrl("postgres"), `CREATE DATABASE "${name}"`);
  const earlier = migrations.slice(0, migrations.indexOf(RENAMED));
  await runSql(url, ...earlier.map(sqlOf), before, ...[RENAMED, RECORDS, SOURCES].map(sqlOf));
});
afterAll(() => dropDatabase(url));

it("makes one record for each plugin that servers and uploaded skills named", async () => {
  await expect(
    runSql(url, `SELECT name, user_id, source FROM plugin ORDER BY name`),
  ).resolves.toEqual([
    { name: "ledger", user_id: null, source: { kind: "uploaded" } },
    { name: "notes", user_id: mira, source: { kind: "uploaded" } },
    {
      name: "post",
      user_id: null,
      source: { kind: "github", owner: "acme", repo: "post", ref: "HEAD", path: "tools" },
    },
  ]);
});

it("keeps every server and leads it to its plugin", async () => {
  await expect(
    runSql(
      url,
      `SELECT s.name, s.address, p.name AS plugin FROM mcp_server s
       LEFT JOIN plugin p ON p.id = s.plugin_id ORDER BY s.name`,
    ),
  ).resolves.toEqual([
    { name: "alone", address: "https://alone.example", plugin: null },
    { name: "books", address: "https://books.example", plugin: "ledger" },
    { name: "mail", address: "https://mail.example", plugin: "post" },
    { name: "parcels", address: "https://parcels.example", plugin: "post" },
  ]);
});

it("places uploaded skills, and leaves one from GitHub on its own", async () => {
  await expect(
    runSql(
      url,
      `SELECT s.name, p.name AS plugin, s.plugin_folder AS folder FROM skill s
       LEFT JOIN plugin p ON p.id = s.plugin_id ORDER BY s.name`,
    ),
  ).resolves.toEqual([
    { name: "diary", plugin: "notes", folder: "diary" },
    { name: "letters", plugin: "post", folder: "letters" },
    { name: "letters-old", plugin: null, folder: null },
    { name: "ours", plugin: null, folder: null },
    { name: "single", plugin: null, folder: null },
    { name: "stamps", plugin: null, folder: null },
  ]);
});

it("gives every version its source, and keeps what the last look found", async () => {
  const { checkedAt, latest, hash: _, ...place } = github;
  await expect(
    runSql(url, `SELECT name, number, source FROM skill_version ORDER BY name, number`),
  ).resolves.toEqual([
    { name: "diary", number: 1, source: fromUpload("c") },
    { name: "letters", number: 1, source: fromUpload(null) },
    { name: "letters", number: 2, source: fromUpload("a") },
    { name: "letters-old", number: 1, source: fromUpload("b") },
    { name: "ours", number: 1, source: { kind: "written" } },
    { name: "single", number: 1, source: fromUpload(null) },
    { name: "stamps", number: 1, source: { ...place, commit: "c1" } },
    { name: "stamps", number: 2, source: { ...place, commit: "c2" } },
  ]);
  await expect(
    runSql(url, `SELECT name, checked_at, latest FROM skill WHERE latest IS NOT NULL`),
  ).resolves.toEqual([{ name: "stamps", checked_at: new Date(checkedAt), latest }]);
});
