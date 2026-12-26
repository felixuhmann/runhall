import type { Role } from "@company/shared";

const JOB_LENGTH = 200;

/** What an agent does, as far as one line of a list shows it. Instructions are never empty. */
export const jobOf = (instructions: string) =>
  (instructions.split("\n", 1)[0] ?? "").replace(/^#+\s+/u, "").slice(0, JOB_LENGTH);

/** The policies on agents apply the same rule. */
export const canEditAgent = (
  agent: { createdBy: string },
  person: { userId: string; role: Role },
): boolean => person.role !== "member" || agent.createdBy === person.userId;
