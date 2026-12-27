import type { Database } from "../repositories/database.ts";
import { logFailure } from "./failure-log.ts";

const HOUR = 60 * 60 * 1000;

/** Deletes what has expired now and every hour. Returns how to stop. */
export function purgeHourly(database: Database): () => void {
  const purge = () => {
    database.purge().catch((error: unknown) => {
      logFailure("Deleting what has expired failed", error);
    });
  };
  purge();
  const timer = setInterval(purge, HOUR);
  return () => {
    clearInterval(timer);
  };
}
