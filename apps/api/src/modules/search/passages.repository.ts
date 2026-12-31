import type { Database } from "@company/db";
import { vector } from "../../database/ranking.ts";

/** The passages that search finds, of every workspace. */
export function passageRecords(db: Database) {
  return {
    /**
     * Gives up to `most` passages of any workspace their meaning, and returns how many. Only one
     * worker does it at a time. The others get 0.
     */
    read: (meaningOf: (text: string) => Promise<Array<number>>, most: number) =>
      db.$transaction(async (tx) => {
        const [turn] = await tx.$queryRaw<
          [{ isMine: boolean }]
        >`SELECT pg_try_advisory_xact_lock(hashtext('runhall passages')) AS "isMine"`;
        const passages = turn.isMine
          ? await tx.$queryRaw<
              Array<{ id: string; written: string }>
            >`SELECT "id", "written" FROM unread_passages(${most}::int)`
          : [];
        const meanings: Array<string> = [];
        for (const { written } of passages) {
          meanings.push(vector(await meaningOf(written)));
        }
        if (passages.length > 0) {
          // All at the end, so that nobody who saves a page waits for the model.
          await tx.$executeRaw`
            SELECT keep_meanings(${passages.map(({ id }) => id)}::uuid[], ${meanings}::text[]::halfvec[])`;
        }
        return passages.length;
      }),
  };
}
