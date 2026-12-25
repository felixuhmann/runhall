// Recreates the test database that DATABASE_URL names, with every migration applied. Tests need an
// installation nobody has claimed, and must never claim the one you develop against.
import { execFileSync } from "node:child_process";

const TEST_PREFIX = "runhall_test";

export function databaseUrl(name) {
  const url = new URL(process.env.DATABASE_URL);
  url.pathname = "/" + name;
  return url.href;
}

const prisma = (url, args, input) =>
  execFileSync("pnpm", ["--filter", "@company/db", "exec", "prisma", ...args], {
    env: { ...process.env, DATABASE_URL: url },
    input,
    stdio: ["pipe", "ignore", "inherit"],
  });

export const runSql = (url, sql) => prisma(url, ["db", "execute", "--stdin"], sql);

export function dropDatabase(url) {
  const name = new URL(url).pathname.slice(1);
  if (!/^\w+$/u.test(name) || !name.startsWith(TEST_PREFIX)) {
    throw new Error("Refusing to drop " + name + ". Test databases start with " + TEST_PREFIX);
  }
  runSql(databaseUrl("postgres"), 'DROP DATABASE IF EXISTS "' + name + '" WITH (FORCE)');
}

export function freshDatabase(url) {
  dropDatabase(url);
  prisma(url, ["migrate", "deploy"]);
}

if (process.argv[1] === import.meta.filename) {
  freshDatabase(process.env.DATABASE_URL);
}
