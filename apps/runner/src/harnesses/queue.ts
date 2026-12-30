import type { Harness } from "./harness.ts";

/**
 * The turns of a thread one after the other, because they work in the same folder. One without tools of
 * its own has nothing to do there, and no other waits for it.
 */
export function oneByOne(run: Harness["run"]): Harness["run"] {
  const turns = new Map<string, Promise<void>>();
  return async (begin, io) => {
    if (!begin.own) {
      await run(begin, io);
      return;
    }
    const { conversationId } = begin;
    const before = turns.get(conversationId);
    const now = (async () => {
      await before;
      if (!io.signal.aborted) {
        await run(begin, io);
      }
    })();
    const settled = now.catch(() => undefined);
    turns.set(conversationId, settled);
    await now.finally(() => {
      if (turns.get(conversationId) === settled) {
        turns.delete(conversationId);
      }
    });
  };
}
