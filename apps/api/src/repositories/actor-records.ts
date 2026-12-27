import type { Prisma } from "@company/db";

/** Who writes a page or changes an issue. An agent does it in a run. */
export interface Signer {
  id: string;
  runId: string | null;
}
export const byPerson = ({ id }: { id: string }): Signer => ({ id, runId: null });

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
