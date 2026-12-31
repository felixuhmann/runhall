import type { Thread } from "@company/shared";

export const nameOfThread = ({ title, question }: Pick<Thread, "title" | "question">) =>
  title ?? question;

/**
 * In the order of `held`, so that no row moves while someone is about to choose one. One that left
 * keeps its place without a thread, unless none is left. Those that came since stand at the end, or
 * wait if `isFixed`, because they would push away what stands below. Nothing is held with null.
 */
export function inOrder<T extends { id: string }>(
  threads: Array<T>,
  held: Array<string> | null,
  isFixed: boolean,
) {
  const byId = new Map(threads.map((thread) => [thread.id, thread]));
  const last = threads.findLastIndex(({ id }) => held?.includes(id));
  // Those after the last one that is held are older, so someone asked for more of them.
  const came = held && isFixed ? threads.slice(last < 0 ? threads.length : last + 1) : threads;
  const ids = new Set([...(threads.length > 0 ? (held ?? []) : []), ...came.map(({ id }) => id)]);
  return [...ids].map((id) => ({ id, thread: byId.get(id) ?? null }));
}

/** Longer than other notes stay, because someone reads this one and then decides. */
export const UNDO_MS = 8000;
