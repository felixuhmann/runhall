import { databaseUrl, freshDatabase, runSql } from "./fresh-database.mjs";

/** One installation with open sign-ups for most tests, and an unclaimed one for the rest. */
export default function setup() {
  const claimed = databaseUrl("runhall_test");
  const unclaimed = databaseUrl("runhall_test_unclaimed");
  freshDatabase(claimed);
  freshDatabase(unclaimed);
  runSql(
    claimed,
    `WITH admin AS (
      INSERT INTO "user" ("name", "email", "emailVerified", "updatedAt")
      VALUES ('Admin', 'admin@example.test', true, now()) RETURNING "id"
    )
    INSERT INTO "installation" ("admin_id", "open_sign_ups") SELECT "id", true FROM admin`,
  );
  process.env.DATABASE_URL = claimed;
  process.env.UNCLAIMED_DATABASE_URL = unclaimed;
}
