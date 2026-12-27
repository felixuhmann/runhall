import { TRASH_DAYS } from "@company/shared";

const DAY = 24 * 60 * 60 * 1000;

/** What a new workspace finds on its home page. */
export const HOME_PAGE = {
  title: "Home",
  body: "Start here. Edit this page to introduce your workspace, and type / to add a page below it.",
};

const SITTING = 10 * 60 * 1000;

/**
 * The editor saves as someone writes. For ten minutes from where they began, their saves are one
 * version, so a new one takes the place of the last. After that the history keeps what was there. The
 * first version always stays. An agent begins a new one with each run.
 */
export const isSameSitting = (
  last: { revision: number; savedById: string; runId: string | null; startedAt: Date },
  author: { id: string; runId: string | null },
) =>
  last.revision > 1 &&
  last.savedById === author.id &&
  last.runId === author.runId &&
  Date.now() - last.startedAt.getTime() < SITTING;

/** Counts a day that has begun as a whole one, so it reaches 0 only when the page is gone. */
export const daysLeft = (trashedAt: Date) =>
  Math.min(TRASH_DAYS, Math.ceil((trashedAt.getTime() - Date.now()) / DAY + TRASH_DAYS));

/** Marks a hit in a snippet. No page can contain these characters. */
export const HIT = { start: "\u0001", end: "\u0002" };

/** Splits a marked snippet into plain segments, so nobody has to interpret markup from a page. */
export function snippetSegments(marked: string) {
  return marked
    .replaceAll(/\s+/gu, " ")
    .split(HIT.start)
    .flatMap((part, index) => {
      if (index === 0) {
        return [{ text: part, hit: false }];
      }
      const [hit = "", rest = ""] = part.split(HIT.end);
      return [
        { text: hit, hit: true },
        { text: rest, hit: false },
      ];
    })
    .filter(({ text }) => text !== "");
}
