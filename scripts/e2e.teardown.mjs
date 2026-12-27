import { databaseUrl } from "./fresh-database.mjs";
import { removeComputers } from "./remove-computers.mjs";

/** The worker removes a computer within a minute, and may be stopped before that. */
export default () => removeComputers(databaseUrl("runhall_test_e2e"));
