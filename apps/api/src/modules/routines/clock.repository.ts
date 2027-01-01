import { inScope } from "@company/db";
import type { Database } from "@company/db";
import type { Reader } from "../../database/actors.ts";
import { routineReader } from "../threads/readers.repository.ts";

/** What the clock of routines asks of every workspace. */
export function clockRecords(db: Database) {
  return {
    /** The one that waits longest first. */
    due: (at: Date) =>
      db.$queryRaw<
        Array<{ workspaceId: string; id: string }>
      >`SELECT * FROM due_routines(${at}::timestamptz)`,

    /**
     * What to look at for routines that wait for something new, the one that waits longest first. At most one
     * for each server, and none for those that are `busy`.
     */
    dueLooks: (at: Date, busy: Array<string>, limit: number) =>
      db.$queryRaw<
        Array<{ workspaceId: string; routineId: string; start: string; server: string }>
      >`SELECT * FROM due_looks(${at}::timestamptz, ${busy}::uuid[]) LIMIT ${limit}`,

    /** Where something happened that no worker has looked at yet, the one that waits longest first. */
    workspacesWithHappenings: () =>
      db.$queryRaw<Array<{ workspaceId: string }>>`SELECT * FROM workspaces_with_happenings()`,

    /** Who reads in the threads of a routine. Null when it is gone. The clock names only the routine. */
    reader: (workspaceId: string, routineId: string): Promise<Reader | null> =>
      inScope(db, { workspaceId }, (tx) => routineReader(tx, routineId)),

    /** A worker that ends late takes nothing back. */
    keep: async (at: Date) => {
      await db.installation.updateMany({
        where: { OR: [{ clockAt: null }, { clockAt: { lt: at } }] },
        data: { clockAt: at },
      });
    },

    /** When a worker last looked which routines are due. */
    lastLook: async () =>
      (await db.installation.findFirst({ select: { clockAt: true } }))?.clockAt ?? null,
  };
}
