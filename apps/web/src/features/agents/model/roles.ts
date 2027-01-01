import type { AgentRoles, ReadRole } from "@company/shared";
import { formatNames } from "@/lib/format/names";

export const NO_ROLES: AgentRoles = { reads: [], edits: [] };

export const isSameRoles = (one: AgentRoles, other: AgentRoles) =>
  (["reads", "edits"] as const).every(
    (grant) =>
      one[grant].length === other[grant].length &&
      one[grant].every((id) => other[grant].includes(id)),
  );

/**
 * What the roles of a public agent mean for it and for one person, as the server decides it.
 * `mine` are the roles this person is in.
 */
export function accessWith(
  roles: AgentRoles,
  readRoles: Array<ReadRole>,
  person: { userId: string; isOwner: boolean; isAdmin: boolean },
) {
  const mine = readRoles.filter(({ memberIds }) => memberIds.includes(person.userId));
  const isMine = (id: string) => mine.some((role) => role.id === id);
  const reads = readRoles.filter(({ id }) => roles.reads.includes(id));
  const readsEveryPage = person.isOwner || mine.some(({ unrestricted }) => unrestricted);
  const missing = readsEveryPage ? [] : reads.filter(({ id }) => !isMine(id));
  const canEdit = person.isOwner || person.isAdmin || roles.edits.some(isMine);
  return {
    mine,
    reads,
    /** The roles it reads with that this person is not in. */
    missing,
    canEdit,
    /** Whether they could neither use nor change it. */
    isOutOfReach: missing.length > 0 && !canEdit,
  };
}

/** What a public agent can read, and who can ask it about that. */
export function describeReads(reads: Array<ReadRole>, workspace: string): string {
  return `${pagesOf(reads, workspace)} ${peopleOf(reads, workspace)}`;
}

const namesOf = (roles: Array<ReadRole>) => formatNames(roles.map(({ name }) => name));

function pagesOf(reads: Array<ReadRole>, workspace: string) {
  const everything = reads.filter(({ unrestricted }) => unrestricted);
  if (everything.length > 0) {
    return `It reads every page of ${workspace}, because ${namesOf(everything)} ${everything.length === 1 ? "does" : "do"}.`;
  }
  return reads.length > 0
    ? `It reads the pages that are open to everyone and those open to ${namesOf(reads)}.`
    : "It reads the pages that are open to everyone, and no others.";
}

function peopleOf(reads: Array<ReadRole>, workspace: string) {
  if (reads.length === 0) {
    return `Everyone in ${workspace} can use it and read its shared threads.`;
  }
  const who = reads.length === 1 ? "People in" : "People who are in all of";
  return `${who} ${namesOf(reads)} can use it and read its shared threads. So can whoever reads every page. They can ask it about everything it reads.`;
}
