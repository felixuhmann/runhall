import type { Prisma, Transaction } from "@company/db";

const invitationFields = {
  id: true,
  email: true,
  role: true,
  expiresAt: true,
} satisfies Prisma.InvitationSelect;

/** Who is invited to the workspace. */
export function invitationRecords(tx: Transaction, workspaceId: string) {
  return {
    list: () =>
      tx.invitation.findMany({
        where: { workspaceId },
        select: invitationFields,
        orderBy: { createdAt: "asc" },
      }),

    from: (invitedBy: string) =>
      tx.invitation.findMany({ where: { workspaceId, invitedBy }, select: invitationFields }),

    find: (key: { id: string } | { tokenHash: string }) =>
      tx.invitation.findFirst({ where: { workspaceId, ...key }, select: invitationFields }),

    save: (
      invitation: Pick<
        Prisma.InvitationCreateManyInput,
        "email" | "role" | "tokenHash" | "expiresAt" | "invitedBy"
      >,
    ) => {
      const { email, ...rotated } = invitation;
      return tx.invitation.upsert({
        where: { workspaceId_email: { workspaceId, email } },
        create: { workspaceId, ...invitation },
        update: rotated,
        select: invitationFields,
      });
    },

    remove: (id: string) => tx.invitation.deleteMany({ where: { workspaceId, id } }),
  };
}
