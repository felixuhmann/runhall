import { connect, inScope } from "@company/db";
import type { Scope } from "@company/db";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { openQueue } from "./queue.ts";
import { workspaceRecords } from "./workspace-records.ts";
import type { WorkspaceRecords } from "./workspace-records.ts";

export type Database = ReturnType<typeof openDatabase>;

/** Whose access a thread works with: its person's, or its public agent's own. */
export type Reader = { userId: string } | { agentId: string; privateTo: string | null };

export function openDatabase(url: string, onQueueError: (error: Error) => void) {
  const db = connect(url);
  const queue = openQueue(url, onQueueError);
  return {
    queue,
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
    ) => inScope(db, scope, (tx) => work(workspaceRecords(tx, scope, queue))),

    /**
     * Who reads in a thread, which never changes. Null when the thread is gone. A job names only
     * the thread, so the worker asks this before it enters as anyone.
     */
    threadReader: (workspaceId: string, conversationId: string): Promise<Reader | null> =>
      inScope(db, { workspaceId }, async (tx) => {
        const [thread] = await tx.$queryRaw<
          Array<{ agentId: string | null; agentKind: string | null; privateTo: string | null }>
        >`SELECT * FROM thread_reader(${conversationId}::uuid)`;
        if (!thread) {
          return null;
        }
        const { agentId, agentKind, privateTo } = thread;
        if (agentId && agentKind === "public") {
          return { agentId, privateTo };
        }
        return privateTo ? { userId: privateTo } : null;
      }),

    /** Deletes what has been in Trash for more than 30 days, in every workspace. */
    purgeExpiredPages: async () => {
      await db.$executeRaw`SELECT purge_expired_pages()`;
    },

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
