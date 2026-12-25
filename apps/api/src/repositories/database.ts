import { connect, inScope } from "@company/db";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { workspaceRecords } from "./workspace-records.ts";
import type { WorkspaceRecords } from "./workspace-records.ts";

export type Database = ReturnType<typeof openDatabase>;

export function openDatabase(url: string) {
  const db = connect(url);
  return {
    authAdapter: prismaAdapter(db, { provider: "postgresql" }),

    membershipsOf: (userId: string) =>
      inScope(db, { userId }, (tx) =>
        tx.membership.findMany({
          where: { userId },
          select: {
            userId: true,
            role: true,
            workspace: { select: { id: true, name: true, kind: true, ownerId: true } },
          },
          orderBy: { joinedAt: "asc" },
        }),
      ),

    inWorkspace: <T>(
      scope: { userId?: string; workspaceId: string },
      work: (records: WorkspaceRecords) => Promise<T>,
    ) => inScope(db, scope, (tx) => work(workspaceRecords(tx, scope.workspaceId))),

    /** A reset link stores the user ID as its value. No other verification in use does. */
    forgetResetLinks: (userId: string) => db.verification.deleteMany({ where: { value: userId } }),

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

    close: () => db.$disconnect(),
  };
}
