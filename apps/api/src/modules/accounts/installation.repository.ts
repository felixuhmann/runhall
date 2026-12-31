import type { Database } from "@company/db";

/** What the one who runs Runhall decides for all workspaces. */
export function installationRecords(db: Database) {
  return {
    /** What marks this installation in Docker. Null until someone claims it. */
    dockerLabel: async () =>
      (await db.installation.findFirst({ select: { dockerLabel: true } }))?.dockerLabel ?? null,

    /** Null until someone claims it. */
    find: () => db.installation.findFirst({ select: { adminId: true, openSignUps: true } }),

    /** Does nothing once the installation has an admin. */
    claim: (adminId: string) =>
      db.installation.createMany({ data: { adminId }, skipDuplicates: true }),

    /** Returns false unless this person is the admin. */
    setOpenSignUps: async (adminId: string, openSignUps: boolean) => {
      const { count } = await db.installation.updateMany({
        where: { adminId },
        data: { openSignUps },
      });
      return count === 1;
    },
  };
}
