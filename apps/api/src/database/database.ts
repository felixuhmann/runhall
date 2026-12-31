import { connect, inScope, withLock } from "@company/db";
import type { Scope } from "@company/db";
import { accountRecords } from "../modules/accounts/accounts.repository.ts";
import { installationRecords } from "../modules/accounts/installation.repository.ts";
import { computerLookups } from "../modules/computers/computers.repository.ts";
import { deviceLookups } from "../modules/devices/gateway.repository.ts";
import { draftAttempts } from "../modules/learning/recordings.repository.ts";
import { clockRecords } from "../modules/routines/clock.repository.ts";
import { passageRecords } from "../modules/search/passages.repository.ts";
import { threadReader } from "../modules/threads/readers.repository.ts";
import { membershipLookups } from "../modules/workspaces/members.repository.ts";
import { openQueue } from "../platform/queue.ts";
import type { Reader } from "./actors.ts";
import { workspaceRecords } from "./records.ts";
import type { WorkspaceRecords } from "./records.ts";

export type Database = ReturnType<typeof openDatabase>;

export function openDatabase(url: string, onQueueError: (error: Error) => void) {
  const db = connect(url);
  const queue = openQueue(url, onQueueError);
  let lastTurn: Promise<unknown> = Promise.resolve();
  return {
    queue,
    accounts: accountRecords(db),
    installation: installationRecords(db),
    memberships: membershipLookups(db),
    devices: deviceLookups(db),
    computers: computerLookups(db),
    recordings: draftAttempts(db),
    passages: passageRecords(db),
    clock: clockRecords(db),

    inWorkspace: <T>(
      scope: Scope & { workspaceId: string },
      work: (records: WorkspaceRecords) => Promise<T>,
      options?: { isSnapshot?: boolean },
    ) => inScope(db, scope, (tx) => work(workspaceRecords(tx, scope, queue)), options),

    /**
     * Who reads in a thread, which never changes. Null when the thread is gone. A job names only
     * the thread, so the worker asks this before it enters as anyone.
     */
    threadReader: (workspaceId: string, conversationId: string): Promise<Reader | null> =>
      inScope(db, { workspaceId }, (tx) => threadReader(tx, conversationId)),

    /**
     * Deletes what has been in Trash for more than 30 days, and what was uploaded a day ago without
     * being sent or recorded a day ago, in every workspace. Also imports that nobody can undo any more,
     * the words that no passage has, what runs of routines wrote long ago, old requests of computers, turns that no worker waits for and what
     * plans were used for more than 92 days ago. Projects and customers go first and alone, so that
     * nothing else is held while they lock their workspaces.
     */
    purge: async () => {
      await db.$executeRaw`SELECT purge_expired_projects()`;
      await db.$executeRaw`SELECT purge_expired_customers()`;
      await db.$executeRaw`SELECT purge_expired_pages(), purge_expired_issues(), purge_expired_routines(), purge_routine_writes(), purge_unsent_files(), purge_sales_imports(), purge_recordings(), purge_device_requests(), purge_turns(), purge_plan_usage(), purge_words()`;
    },

    /**
     * Only one worker at a time does this, whatever process it runs in and however long it takes.
     * The signal aborts when the turn is lost. Within this process they wait here, so that waiting
     * takes one connection. An error that `endsAll` accepts also goes to those who wait here now.
     */
    inTurn: <T>(
      work: (held: AbortSignal) => Promise<T>,
      endsAll: (error: unknown) => boolean,
    ): Promise<T> => {
      const mine = lastTurn.then(() => withLock(url, "runhall computers", work));
      const turn = mine.then(
        () => undefined,
        (error: unknown) => {
          if (endsAll(error)) {
            throw error;
          }
        },
      );
      lastTurn = turn;
      turn.catch(() => {
        // Whoever comes later tries again.
        if (lastTurn === turn) {
          lastTurn = Promise.resolve();
        }
      });
      return mine;
    },

    close: () => Promise.all([db.$disconnect(), queue.close()]),
  };
}
