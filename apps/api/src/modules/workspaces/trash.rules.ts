import { TRASH_DAYS } from "@company/shared";

const DAY = 24 * 60 * 60 * 1000;

/** Counts a day that has begun as a whole one, so it reaches 0 only when the page is gone. */
export const daysLeft = (trashedAt: Date) =>
  Math.min(TRASH_DAYS, Math.ceil((trashedAt.getTime() - Date.now()) / DAY + TRASH_DAYS));
