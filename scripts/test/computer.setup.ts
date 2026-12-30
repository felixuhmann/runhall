import { claimedDatabase, databaseUrl } from "../fresh-database.mts";
import { removeComputers } from "../stack/remove-computers.ts";

// Its own name, because the other tests of the database can run at the same time.
const name = "runhall_test_computers_" + process.env.VITEST_POOL_ID;
// A run that someone killed leaves some behind.
await removeComputers(databaseUrl(name));
await claimedDatabase(name);
