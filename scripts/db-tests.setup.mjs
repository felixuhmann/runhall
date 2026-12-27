import { claimedDatabase } from "./fresh-database.mjs";

/** Every file of tests has a database of its own, because a worker takes every job in its database. */
await claimedDatabase("runhall_test_" + process.env.VITEST_POOL_ID);
