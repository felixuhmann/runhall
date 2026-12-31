import type { Role } from "@company/shared";

/** What a new workspace finds on its home page. */
export const HOME_PAGE = {
  title: "Home",
  body: "Start here. Edit this page to introduce your workspace, and type / to add a page below it.",
};

const SITTING = 10 * 60 * 1000;

interface Author {
  id: string;
  /** Null for a person. */
  runId: string | null;
}

interface LastSave {
  revision: number;
  savedById: string;
  runId: string | null;
  startedAt: Date;
}

/**
 * The editor saves as someone writes. For ten minutes from where they began, their saves are one
 * version, so a new one takes the place of the last. After that the history keeps what was there. The
 * first version always stays. An agent begins a new one with each run.
 */
const isSameSitting = (last: LastSave, author: Author, now: Date) =>
  last.revision > 1 &&
  last.savedById === author.id &&
  last.runId === author.runId &&
  now.getTime() - last.startedAt.getTime() < SITTING;

/** The version that a save makes, and the one it takes the place of. */
export const nextRevision = (last: LastSave, author: Author, now: Date) =>
  isSameSitting(last, author, now)
    ? { next: { number: last.revision + 1, startedAt: last.startedAt }, replaces: last.revision }
    : { next: { number: last.revision + 1 }, replaces: null };

/**
 * Whether this person decides who reads a page they can already read. The home page stays open to
 * everyone.
 */
export function canManageAccess(
  /** `canEditCreator` is about the agent that created it. False for a page of a person. */
  page: { id: string; createdBy: string; canEditCreator: boolean },
  workspace: { id: string },
  person: { userId: string; role: Role },
): boolean {
  return (
    page.id !== workspace.id &&
    (page.createdBy === person.userId || page.canEditCreator || person.role !== "member")
  );
}

export interface Selected {
  readerIds: Array<string>;
  roleIds: Array<string>;
}

const sameIds = (some: Array<string>, others: Array<string>) =>
  some.length === others.length && some.every((id) => others.includes(id));

export const areSameReaders = (some: Selected | null, others: Selected | null) =>
  some && others
    ? sameIds(some.readerIds, others.readerIds) && sameIds(some.roleIds, others.roleIds)
    : some === others;
