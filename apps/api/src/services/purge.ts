import type { Database } from "../repositories/database.ts";
import { logFailure } from "./failure-log.ts";

const DAY = 24 * 60 * 60 * 1000;

/** Deletes expired pages and unsent files now and once a day. Returns how to stop. */
export function purgeDaily(database: Database): () => void {
  const purge = () => {
    database.purge().catch((error: unknown) => {
      logFailure("Deleting expired pages and files failed", error);
    });
  };
  purge();
  const timer = setInterval(purge, DAY);
  return () => {
    clearInterval(timer);
  };
}
