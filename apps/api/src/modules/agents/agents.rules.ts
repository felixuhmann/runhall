import type { AgentRoles } from "@company/shared";

const JOB_LENGTH = 200;

/** What an agent does, as far as one line of a list shows it. Instructions are never empty. */
export const jobOf = (instructions: string) =>
  (instructions.split("\n", 1)[0] ?? "").replace(/^#+\s+/u, "").slice(0, JOB_LENGTH);

export const rolesOf = ({
  roles,
}: {
  roles: Array<{ roleId: string; grants: "reads" | "edits" }>;
}): AgentRoles => {
  const granting = (wanted: "reads" | "edits") =>
    roles.flatMap(({ roleId, grants }) => (grants === wanted ? [roleId] : [])).toSorted();
  return { reads: granting("reads"), edits: granting("edits") };
};

export const sameIds = (some: Array<string>, others: Array<string>) =>
  some.length === others.length && some.every((id) => others.includes(id));

export const sameRoles = (some: AgentRoles, others: AgentRoles) =>
  sameIds(some.reads, others.reads) && sameIds(some.edits, others.edits);

export const distinct = ({ reads, edits }: AgentRoles): AgentRoles => ({
  reads: [...new Set(reads)],
  edits: [...new Set(edits)],
});
