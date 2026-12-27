import { vi } from "vite-plus/test";
import { databaseUrl, freshDatabase, runSql } from "./fresh-database.mjs";

/** Every file of tests has a database of its own, because a worker takes every job in its database. */
process.env.DATABASE_URL = databaseUrl("runhall_test_" + process.env.VITEST_POOL_ID);
await freshDatabase(process.env.DATABASE_URL);
await runSql(
  process.env.DATABASE_URL,
  `WITH admin AS (
    INSERT INTO "user" ("name", "email", "emailVerified", "updatedAt")
    VALUES ('Admin', 'admin@example.test', true, now()) RETURNING "id"
  )
  INSERT INTO "installation" ("admin_id", "open_sign_ups") SELECT "id", true FROM admin`,
);

// No wait gives up before this, because a busy computer can take that long.
const LEAST = 20_000;
const { waitFor } = vi;
vi.waitFor = (check, options = {}) => {
  const { timeout = 0, ...rest } = typeof options === "number" ? { timeout: options } : options;
  return waitFor(check, { ...rest, timeout: Math.max(timeout, LEAST) });
};
