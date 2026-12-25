import { databaseUrl, freshDatabase, runSql } from "./fresh-database.mjs";

function claimed(name) {
  const url = databaseUrl(name);
  freshDatabase(url);
  runSql(
    url,
    `WITH admin AS (
      INSERT INTO "user" ("name", "email", "emailVerified", "updatedAt")
      VALUES ('Admin', 'admin@example.test', true, now()) RETURNING "id"
    )
    INSERT INTO "installation" ("admin_id", "open_sign_ups") SELECT "id", true FROM admin`,
  );
  return url;
}

/** A worker takes every job in its database, so each file of tests with workers has its own. */
export default function setup() {
  process.env.UNCLAIMED_DATABASE_URL = databaseUrl("runhall_test_unclaimed");
  freshDatabase(process.env.UNCLAIMED_DATABASE_URL);
  process.env.ASK_DATABASE_URL = claimed("runhall_test_ask");
  process.env.LONG_DATABASE_URL = claimed("runhall_test_long");
  process.env.CRASHES_DATABASE_URL = claimed("runhall_test_crashes");
  process.env.WORKERS_DATABASE_URL = claimed("runhall_test_workers");
  process.env.QUESTIONS_DATABASE_URL = claimed("runhall_test_questions");
  process.env.DATABASE_URL = claimed("runhall_test");
}
