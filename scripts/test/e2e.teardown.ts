import { databaseUrl } from "../fresh-database.mts";
import { removeComputers } from "../stack/remove-computers.ts";

/** The worker removes a computer within a minute, and may be stopped before that. */
export default () => removeComputers(databaseUrl("runhall_test_e2e"));
