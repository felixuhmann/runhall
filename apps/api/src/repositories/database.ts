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

    /** Ends the person's other reset links, which store the user ID as their value. */
    finishReset: (userId: string) =>
      db.$transaction([
        db.verification.deleteMany({ where: { value: userId } }),
        db.user.update({ where: { id: userId }, data: { emailVerified: true } }),
      ]),

    close: () => db.$disconnect(),
  };
}
