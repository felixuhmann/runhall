import type { Prisma, Transaction } from "@company/db";
import { currency } from "@company/shared";
import { actorFields } from "../../database/actors.ts";
import type { WorkspaceEvent } from "./workspaces.schemas.ts";

/** The workspace itself. Row-level security also shows a person their other ones, so every query names it. */
export function ownWorkspaceRecords(tx: Transaction, workspaceId: string) {
  return {
    prefix: async () => {
      const { issuePrefix } = await tx.workspace.findUniqueOrThrow({
        where: { id: workspaceId },
        select: { issuePrefix: true },
      });
      return issuePrefix;
    },

    timeZone: async () => {
      const { timeZone } = await tx.workspace.findUniqueOrThrow({
        where: { id: workspaceId },
        select: { timeZone: true },
      });
      return timeZone;
    },

    currency: async () => {
      const row = await tx.workspace.findUniqueOrThrow({
        where: { id: workspaceId },
        select: { currency: true },
      });
      return currency.parse(row.currency);
    },

    find: () =>
      tx.workspace.findUnique({
        where: { id: workspaceId },
        select: {
          id: true,
          name: true,
          timeZone: true,
          issuePrefix: true,
          currency: true,
          ownerId: true,
          owner: { select: { user: { select: { name: true } } } },
        },
      }),

    lastEdit: () =>
      tx.workspaceEvent.findFirst({
        where: { workspaceId, kind: "workspace.edited" satisfies WorkspaceEvent["kind"] },
        select: { createdAt: true, actor: { select: actorFields } },
        orderBy: { createdAt: "desc" },
      }),

    /** Returns false when the ID is taken. */
    create: async (
      ownerId: string,
      workspace: Pick<Prisma.WorkspaceCreateManyInput, "name" | "timeZone" | "issuePrefix">,
    ) => {
      const { count } = await tx.workspace.createMany({
        data: { id: workspaceId, ownerId, ...workspace },
        skipDuplicates: true,
      });
      return count === 1;
    },

    edit: (values: {
      name?: string;
      timeZone?: string;
      issuePrefix?: string;
      currency?: string;
      ownerId?: string;
    }) => tx.workspace.updateMany({ where: { id: workspaceId }, data: values }),

    /** Takes everything in the workspace with it. */
    remove: () => tx.workspace.deleteMany({ where: { id: workspaceId } }),

    /** Stamped here because the transaction may have started long before it got the lock. */
    record: (actorId: string, event: WorkspaceEvent) =>
      tx.workspaceEvent.create({
        data: { workspaceId, actorId, createdAt: new Date(), ...event },
        select: { id: true },
      }),
  };
}
