import { TRASH_DAYS } from "@company/shared";
import type { TrashItem } from "@company/shared";

interface Named {
  id: string;
  name: string;
}
/** What a move of something to Trash or back is about. Its area finds it, also when it is in Trash. */
export interface TrashMove {
  item: TrashItem;
  isTrashed: boolean;
  /** The contacts and deals that a company takes along or brings back. */
  along: Array<Named>;
  /** The company in Trash that has to come back first. */
  first: Named | null;
  /** What a move leaves as it is, in words. The contacts and deals have a line of their own. */
  stays: string | null;
}

const DAY = 24 * 60 * 60 * 1000;

/** Counts a day that has begun as a whole one, so it reaches 0 only when the page is gone. */
export const daysLeft = (trashedAt: Date) =>
  Math.min(TRASH_DAYS, Math.ceil((trashedAt.getTime() - Date.now()) / DAY + TRASH_DAYS));
