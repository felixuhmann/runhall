import type { Prisma, Transaction } from "@company/db";

/** Who writes a page or changes an issue. An agent does it in a run. */
export interface Signer {
  id: string;
  runId: string | null;
}
export const byPerson = ({ id }: { id: string }): Signer => ({ id, runId: null });

/** Of a run. Row-level security leaves it out when the acting person cannot open its thread. */
export const runFields = {
  conversation: { select: { id: true, agentId: true } },
} satisfies Prisma.RunSelect;
export const threadOf = (run: Prisma.RunGetPayload<{ select: typeof runFields }> | null) =>
  run && { agentId: run.conversation.agentId, conversationId: run.conversation.id };

export const actorFields = {
  name: true,
  face: true,
  user: { select: { name: true } },
} satisfies Prisma.ActorSelect;

type ActorRow = Prisma.ActorGetPayload<{ select: typeof actorFields }>;

/** A person’s name comes from their account. An agent keeps its own, also after it was deleted. */
export const nameOf = ({ name, user }: Pick<ActorRow, "name" | "user">) => user?.name ?? name ?? "";

/** Only an agent has a face. */
export const authorOf = (actor: ActorRow) => ({ name: nameOf(actor), face: actor.face });

/** What the actors with these IDs are called, also those who left. */
export async function namesOf(tx: Transaction, workspaceId: string, ids: Array<string>) {
  const actors = await tx.actor.findMany({
    where: { workspaceId, id: { in: ids } },
    select: { id: true, ...actorFields },
  });
  const names = new Map(actors.map((actor) => [actor.id, nameOf(actor)]));
  return (id: string) => names.get(id) ?? "";
}

/**
 * Whose access a thread works with: its person's, or its public agent's own. `signsAs` is the
 * private agent that works for the person. A public agent signs as itself.
 */
export type Reader =
  | { userId: string; signsAs?: string }
  | { agentId: string; privateTo: string | null };

export function actorRecords(tx: Transaction, workspaceId: string) {
  return {
    /** The names of people and agents, also of those who left or were deleted. */
    names: async (ids: Array<string>) => {
      const found = await tx.actor.findMany({
        where: { workspaceId, id: { in: ids } },
        select: { id: true, ...actorFields },
      });
      return new Map(found.map(({ id, ...named }) => [id, nameOf(named)]));
    },
  };
}
