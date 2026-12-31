import { execFileSync } from "node:child_process";
import { expect, it } from "vite-plus/test";
import { runSql } from "../fresh-database.mts";

// Mistakes in a migration that PostgreSQL accepts, and that show only when a row is deleted or a name is misused.
const rows = (sql: string) => runSql(process.env.DATABASE_URL ?? "", sql);

it("clears only columns that may be empty when what they point to is deleted", async () => {
  // Prisma writes SET NULL for the whole key, workspace included. The migration has to name the column.
  const refusing = await rows(`
    SELECT conrelid::regclass::text AS "table", conname AS key FROM pg_constraint
    WHERE contype = 'f' AND confdeltype = 'n' AND EXISTS (
      SELECT FROM pg_attribute WHERE attrelid = conrelid AND attnotnull
        AND attnum = ANY (coalesce(confdelsetcols, conkey)))`);
  expect(refusing).toEqual([]);
});

it("gives every function that reads past the policies an empty search path", async () => {
  const open = await rows(`
    SELECT proname FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND prosecdef
      AND NOT coalesce('search_path=""' = ANY (proconfig), false)`);
  expect(open).toEqual([]);
});

it("has the tables and columns that the Prisma schema says", () => {
  // Prisma cannot say SET NULL for one column, nor some indexes, so it always reports keys and indexes.
  const diff = execFileSync(
    "pnpm",
    [
      "--filter",
      "@company/db",
      "exec",
      "prisma",
      "migrate",
      "diff",
      "--from-config-datasource",
      "--to-schema",
      "prisma/schema.prisma",
    ],
    { encoding: "utf8" },
  );
  expect(diff).toContain("Changed the");
  expect(
    diff
      .split("\n")
      .filter((line) => /^\s*\[/u.test(line))
      .filter((line) => !/^\[\*\] Changed the|(?:index|foreign key) on columns/u.test(line)),
  ).toEqual([]);
});
