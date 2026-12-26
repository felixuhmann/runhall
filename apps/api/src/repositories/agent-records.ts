import type { Prisma, Transaction } from "@company/db";
import { actorFields } from "./actor-records.ts";
import { unlessModelRemoved } from "./picked-model.ts";
import type { PickedModel } from "./picked-model.ts";

const versionFields = {
  number: true,
  instructions: true,
  connectionId: true,
  model: true,
  createdAt: true,
  author: { select: actorFields },
} satisfies Prisma.AgentVersionSelect;

const agentFields = {
  id: true,
  createdBy: true,
  actor: { select: { name: true, face: true } },
  creator: { select: actorFields },
  newest: { select: versionFields },
  shares: {
    select: {
      userId: true,
      member: { select: { user: { select: { name: true } } } },
      taken: { select: versionFields },
    },
  },
} satisfies Prisma.AgentSelect;

interface Named {
  name: string;
  face: string;
}
export interface Told {
  instructions: string;
  model: PickedModel | null;
}

/**
 * The agents of one workspace that the acting person can use or edit, inside one transaction.
 * Row-level security leaves out the rest, and the shares of others for someone who cannot edit one.
 */
export function agentRecords(tx: Transaction, workspaceId: string) {
  const key = (id: string) => ({ workspaceId_id: { workspaceId, id } });

  /** Returns false when the model was removed. */
  const addVersion = async (
    authorId: string,
    agentId: string,
    number: number,
    { instructions, model }: Told,
  ) =>
    (await unlessModelRemoved(
      tx.agentVersion.createMany({
        data: { workspaceId, agentId, number, instructions, ...model, createdBy: authorId },
      }),
    )) !== null;

  return {
    all: () => tx.agent.findMany({ where: { workspaceId }, select: agentFields }),

    find: (id: string) => tx.agent.findUnique({ where: key(id), select: agentFields }),

    /** Holds until the transaction ends, so that edits of one agent take turns. */
    lock: async (id: string) => {
      await tx.$queryRaw`
        SELECT 1 FROM "agent" WHERE "workspace_id" = ${workspaceId}::uuid AND "id" = ${id}::uuid FOR UPDATE`;
    },

    /** Returns false when the ID was taken before, also by an agent that is deleted by now. */
    reserve: async (id: string, { name, face }: Named) => {
      const { count } = await tx.actor.createMany({
        data: { workspaceId, id, kind: "agent", name, face },
        skipDuplicates: true,
      });
      return count === 1;
    },

    /** Needs `reserve`. Returns false when the model was removed. */
    create: async (creatorId: string, id: string, told: Told) => {
      await tx.agent.createMany({
        data: { workspaceId, id, kind: "private", createdBy: creatorId, version: 1 },
      });
      return addVersion(creatorId, id, 1, told);
    },

    rename: (id: string, { name, face }: Named) =>
      tx.actor.updateMany({ where: { workspaceId, id }, data: { name, face } }),

    /** The only way instructions change. Needs `lock`. Returns false when the model was removed. */
    saveVersion: async (authorId: string, id: string, number: number, told: Told) => {
      await tx.agent.updateMany({ where: { workspaceId, id }, data: { version: number } });
      return addVersion(authorId, id, number, told);
    },

    versions: (agentId: string) =>
      tx.agentVersion.findMany({
        where: { workspaceId, agentId },
        select: versionFields,
        orderBy: { number: "desc" },
      }),

    version: (agentId: string, number: number) =>
      tx.agentVersion.findUnique({
        where: { workspaceId_agentId_number: { workspaceId, agentId, number } },
        select: versionFields,
      }),

    /** Leaves out those who have it already, so they keep the version they use. */
    share: (agentId: string, version: number, userIds: Array<string>) =>
      tx.agentShare.createMany({
        data: userIds.map((userId) => ({ workspaceId, agentId, userId, version })),
        skipDuplicates: true,
      }),

    unshare: (agentId: string, userId: string) =>
      tx.agentShare.deleteMany({ where: { workspaceId, agentId, userId } }),

    /** Only ever forward. */
    take: (agentId: string, userId: string, version: number) =>
      tx.agentShare.updateMany({
        where: { workspaceId, agentId, userId, version: { lt: version } },
        data: { version },
      }),

    /** Its versions, shares and threads go with it. What it did keeps its name. */
    remove: (id: string) => tx.agent.deleteMany({ where: { workspaceId, id } }),
  };
}
