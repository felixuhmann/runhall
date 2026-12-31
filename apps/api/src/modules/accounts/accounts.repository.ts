import type { Database } from "@company/db";
import { prismaAdapter } from "better-auth/adapters/prisma";

/** The accounts of people, which belong to no workspace. */
export function accountRecords(db: Database) {
  return {
    authAdapter: prismaAdapter(db, { provider: "postgresql" }),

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
  };
}
