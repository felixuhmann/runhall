/** Unlike `once` of Node, this also says it when the signal has aborted already. */
export const whenAborted = (signal: AbortSignal) =>
  new Promise<void>((done) => {
    if (signal.aborted) {
      done();
    }
    signal.addEventListener("abort", () => done(), { once: true });
  });

/**
 * The one way in which a turn ends, whatever the reason. It shuts before `end` begins: from then on no
 * answer goes to the harness any more, because it would ask its model once more about it.
 */
export function endingOf(signal: AbortSignal, end: () => Promise<void>) {
  let isOver = false;
  let ending: Promise<void> | undefined;
  const stop = () => {
    isOver = true;
    ending ??= end();
    return ending;
  };
  const onAbort = () => void stop();
  signal.addEventListener("abort", onAbort, { once: true });
  if (signal.aborted) {
    onAbort();
  }
  return {
    stop,
    isOver: () => isOver,
    /** What `answer` brings, and nothing once the turn is over. */
    unlessOver: async <T>(answer: Promise<T>): Promise<T> => {
      try {
        const brought = await answer;
        if (!isOver) {
          return brought;
        }
      } catch (error) {
        if (!isOver) {
          throw error;
        }
      }
      return Promise.withResolvers<never>().promise;
    },
    /** The turn is through. Waits for the end, if it had to be ended. */
    settled: async () => {
      signal.removeEventListener("abort", onAbort);
      await ending;
    },
  };
}
export type Ending = ReturnType<typeof endingOf>;
