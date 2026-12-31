import { connect, inScope, withLock } from "@company/db";
import type { Scope } from "@company/db";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { deviceLookups } from "../modules/devices/devices.repository.ts";
import { routineReader, threadReader } from "../modules/threads/readers.repository.ts";
import { openQueue } from "../platform/queue.ts";
import type { DraftJob } from "../platform/queue.ts";
import { vector } from "./ranking.ts";
import { workspaceRecords } from "./records.ts";
import type { WorkspaceRecords } from "./records.ts";

export type Database = ReturnType<typeof openDatabase>;

/**
 * Whose access a thread works with: its person's, or its public agent's own. `signsAs` is the
 * private agent that works for the person. A public agent signs as itself.
 */
export type Reader =
  | { userId: string; signsAs?: string }
  | { agentId: string; privateTo: string | null };

export function openDatabase(url: string, onQueueError: (error: Error) => void) {
  const db = connect(url);
  const queue = openQueue(url, onQueueError);
  let lastTurn: Promise<unknown> = Promise.resolve();
  return {
    queue,
    devices: deviceLookups(db),
    authAdapter: prismaAdapter(db, { provider: "postgresql" }),

    membershipsOf: (userId: string) =>
      inScope(db, { userId }, (tx) =>
        tx.membership.findMany({
          where: { userId },
          select: {
            userId: true,
            role: true,
            workspace: { select: { id: true, name: true, ownerId: true } },
          },
          orderBy: { joinedAt: "asc" },
        }),
      ),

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

    /** The same for a routine, whose clock names only the routine. */
    routineReader: (workspaceId: string, routineId: string): Promise<Reader | null> =>
      inScope(db, { workspaceId }, (tx) => routineReader(tx, routineId)),

    /** Those of every workspace, the one that waits longest first. */
    dueRoutines: (at: Date) =>
      db.$queryRaw<
        Array<{ workspaceId: string; id: string }>
      >`SELECT * FROM due_routines(${at}::timestamptz)`,

    /** What events started in any workspace and no worker began yet, the oldest first. */
    waitingRoutineRuns: () =>
      db.$queryRaw<
        Array<{ workspaceId: string; routineId: string; id: string }>
      >`SELECT * FROM waiting_routine_runs()`,

    /** A worker that ends late takes nothing back. */
    keepClock: async (at: Date) => {
      await db.installation.updateMany({
        where: { OR: [{ clockAt: null }, { clockAt: { lt: at } }] },
        data: { clockAt: at },
      });
    },

    /** When a worker last looked which routines are due. */
    clockAt: async () =>
      (await db.installation.findFirst({ select: { clockAt: true } }))?.clockAt ?? null,

    /**
     * Deletes what has been in Trash for more than 30 days, and what was uploaded a day ago without
     * being sent or recorded a day ago, in every workspace. Also imports that nobody can undo any more,
     * the words that no passage has, old requests of computers, turns that no worker waits for and what
     * plans were used for more than 92 days ago. Projects and customers go first and alone, so that
     * nothing else is held while they lock their workspaces.
     */
    purge: async () => {
      await db.$executeRaw`SELECT purge_expired_projects()`;
      await db.$executeRaw`SELECT purge_expired_customers()`;
      await db.$executeRaw`SELECT purge_expired_pages(), purge_expired_issues(), purge_unsent_files(), purge_sales_imports(), purge_recordings(), purge_device_requests(), purge_turns(), purge_plan_usage(), purge_words()`;
    },

    /**
     * Gives up to `most` passages of any workspace their meaning, and returns how many. Only one
     * worker does it at a time. The others get 0.
     */
    readPassages: (meaningOf: (text: string) => Promise<Array<number>>, most: number) =>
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

    /** Lets its person try again, unless this attempt has saved something. Also when they lost access. */
    endDraftAttempt: async ({ workspaceId, recordingId, attempt }: DraftJob) => {
      await db.$executeRaw`
        SELECT end_draft_attempt(${workspaceId}::uuid, ${recordingId}::uuid, ${attempt}::uuid)`;
    },

    /** Those of these computers that still exist, in any workspace. */
    existingComputers: async (ids: Array<string>) => {
      const rows = await db.$queryRaw<
        Array<{ id: string }>
      >`SELECT existing_computers(${ids}::uuid[]) AS "id"`;
      return new Set(rows.map(({ id }) => id));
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

    /** What marks this installation in Docker. Null until someone claims it. */
    dockerLabel: async () =>
      (await db.installation.findFirst({ select: { dockerLabel: true } }))?.dockerLabel ?? null,

    /** A reset link stores the user ID as its value. No other verification in use does. */
    forgetResetLinks: (userId: string) => db.verification.deleteMany({ where: { value: userId } }),

    /**
     * Creates an account whose address is already proven, or takes over an unconfirmed one, which
     * belongs to nobody yet. Returns false when a confirmed account has the address. The row lock
     * lets only one of two simultaneous requests win.
     */
    createConfirmedUser: ({
      name,
      email,
      password,
    }: {
      name: string;
      email: string;
      password: string;
    }) =>
      db.$transaction(async (tx) => {
        await tx.user.createMany({
          data: { name, email, emailVerified: false },
          skipDuplicates: true,
        });
        const [user] = await tx.$queryRaw<
          Array<{ id: string; emailVerified: boolean }>
        >`SELECT "id", "emailVerified" FROM "user" WHERE "email" = ${email} FOR UPDATE`;
        if (!user || user.emailVerified) {
          return false;
        }
        const { id } = user;
        await tx.account.deleteMany({ where: { userId: id } });
        // The shape Better Auth gives an account with a password.
        await tx.account.create({
          data: { userId: id, accountId: id, providerId: "credential", password },
        });
        await tx.user.update({ where: { id }, data: { name, emailVerified: true } });
        return true;
      }),

    setTimeZone: (userId: string, timeZone: string) =>
      db.user.updateMany({
        where: { id: userId, OR: [{ timeZone: null }, { timeZone: { not: timeZone } }] },
        data: { timeZone },
      }),

    /** Null until someone claims it. */
    installation: () => db.installation.findFirst({ select: { adminId: true, openSignUps: true } }),

    /** Does nothing once the installation has an admin. */
    claimInstallation: (adminId: string) =>
      db.installation.createMany({ data: { adminId }, skipDuplicates: true }),

    /** Returns false unless this person is the admin. */
    setOpenSignUps: async (adminId: string, openSignUps: boolean) => {
      const { count } = await db.installation.updateMany({
        where: { adminId },
        data: { openSignUps },
      });
      return count === 1;
    },

    close: () => Promise.all([db.$disconnect(), queue.close()]),
  };
}
