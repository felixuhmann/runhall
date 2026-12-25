import type { Database } from "../repositories/database.ts";
import { logFailure } from "./failure-log.ts";

const DAY = 24 * 60 * 60 * 1000;

/** Deletes expired pages now and once a day. Returns how to stop. */
export function purgeDaily(database: Database): () => void {
  const purge = () => {
    database.purgeExpiredPages().catch((error: unknown) => {
      logFailure("Deleting expired pages failed", error);
    });
  };
  purge();
  const timer = setInterval(purge, DAY);
  return () => {
    clearInterval(timer);
  };
}
