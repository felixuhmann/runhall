// Recreates the test database that DATABASE_URL names, with every migration applied. Tests need an
// installation nobody has claimed, and must never claim the one you develop against.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import pg from "pg";

const TEST_PREFIX = "runhall_test";
const TEMPLATE_PREFIX = TEST_PREFIX + "_template_";
const MIGRATIONS = resolve(import.meta.dirname, "../packages/db/prisma/migrations");

export function databaseUrl(name) {
  const url = new URL(process.env.DATABASE_URL);
  url.pathname = "/" + name;
  return url.href;
}

export async function runSql(url, ...statements) {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    let result;
    for (const statement of statements) {
      result = await client.query(statement);
    }
    return result.rows;
  } finally {
    await client.end();
  }
}

const drop = (name) => `DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`;

function testName(url) {
  const name = new URL(url).pathname.slice(1);
  if (!/^\w+$/u.test(name) || !name.startsWith(TEST_PREFIX)) {
    throw new Error("Refusing to drop " + name + ". Test databases start with " + TEST_PREFIX);
  }
  return name;
}

export const dropDatabase = (url) => runSql(databaseUrl("postgres"), drop(testName(url)));

/** Applies the migrations once for each version of them. Every test database is a copy. */
export async function migrateTemplate() {
  const hash = createHash("sha256");
  for (const file of readdirSync(MIGRATIONS, { encoding: "utf8", recursive: true }).toSorted()) {
    if (file.endsWith(".sql")) {
      hash.update(file).update(readFileSync(resolve(MIGRATIONS, file)));
    }
  }
  const template = TEMPLATE_PREFIX + hash.digest("hex").slice(0, 12);
  const postgres = databaseUrl("postgres");
  const found = await runSql(
    postgres,
    `SELECT datname FROM pg_database WHERE starts_with(datname, '${TEMPLATE_PREFIX}')`,
  );
  if (!found.some(({ datname }) => datname === template)) {
    // Named last, so that a template is never half migrated.
    const unfinished = template + "_" + process.pid;
    execFileSync("pnpm", ["--filter", "@company/db", "exec", "prisma", "migrate", "deploy"], {
      env: { ...process.env, DATABASE_URL: databaseUrl(unfinished) },
      stdio: ["ignore", "ignore", "inherit"],
    });
    await runSql(
      postgres,
      ...found.map(({ datname }) => drop(datname)),
      `ALTER DATABASE "${unfinished}" RENAME TO "${template}"`,
    );
  }
  return template;
}

export async function freshDatabase(url) {
  const name = testName(url);
  const template = await migrateTemplate();
  await runSql(
    databaseUrl("postgres"),
    drop(name),
    `CREATE DATABASE "${name}" TEMPLATE "${template}"`,
    // Only a crash of PostgreSQL could lose a commit, and no test crashes it.
    `ALTER DATABASE "${name}" SET synchronous_commit = off`,
  );
}

/** Makes a fresh database with an admin, and names it in DATABASE_URL. */
export async function claimedDatabase(name) {
  const url = databaseUrl(name);
  await freshDatabase(url);
  await runSql(
    url,
    `WITH admin AS (
      INSERT INTO "user" ("name", "email", "emailVerified", "updatedAt")
      VALUES ('Admin', 'admin@example.test', true, now()) RETURNING "id"
    )
    INSERT INTO "installation" ("admin_id", "open_sign_ups") SELECT "id", true FROM admin`,
  );
  process.env.DATABASE_URL = url;
}

if (process.argv[1] === import.meta.filename) {
  await freshDatabase(process.env.DATABASE_URL);
}
