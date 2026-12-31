import type { Harness } from "./harness.ts";

/**
 * The turns of a thread one after the other, because they work in the same folder. One without tools of
 * its own has nothing to do there, and no other waits for it.
 */
export function oneByOne(run: Harness["run"]): Harness["run"] {
  const turns = new Map<string, Promise<void>>();
  const start: Harness["run"] = (begin, turn) => {
    turn.begins();
    return run(begin, turn);
  };
  return async (begin, turn) => {
    if (!begin.own) {
      await start(begin, turn);
      return;
    }
    const { conversationId } = begin;
    const before = turns.get(conversationId);
    const now = (async () => {
      await before;
      if (!turn.signal.aborted) {
        await start(begin, turn);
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
