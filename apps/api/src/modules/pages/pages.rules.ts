import { TRASH_DAYS } from "@company/shared";

const DAY = 24 * 60 * 60 * 1000;

/** What a new workspace finds on its home page. */
export const HOME_PAGE = {
  title: "Home",
  body: "Start here. Edit this page to introduce your workspace, and type / to add a page below it.",
};

const SITTING = 10 * 60 * 1000;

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
const isSameSitting = (last: LastSave, author: { id: string; runId: string | null }) =>
  last.revision > 1 &&
  last.savedById === author.id &&
  last.runId === author.runId &&
  Date.now() - last.startedAt.getTime() < SITTING;

/** The version that a save makes, and the one it takes the place of. */
export const nextRevision = (last: LastSave, author: { id: string; runId: string | null }) =>
  isSameSitting(last, author)
    ? { next: { number: last.revision + 1, startedAt: last.startedAt }, replaces: last.revision }
    : { next: { number: last.revision + 1 }, replaces: null };

/** Counts a day that has begun as a whole one, so it reaches 0 only when the page is gone. */
export const daysLeft = (trashedAt: Date) =>
  Math.min(TRASH_DAYS, Math.ceil((trashedAt.getTime() - Date.now()) / DAY + TRASH_DAYS));
