import type { Prisma } from "@company/db";

export const actorFields = {
  name: true,
  user: { select: { name: true } },
} satisfies Prisma.ActorSelect;

/** A person’s name comes from their account. An agent keeps its own, also after it was deleted. */
export const nameOf = ({ name, user }: { name: string | null; user: { name: string } | null }) =>
  user?.name ?? name ?? "";
