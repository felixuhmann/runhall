import { useState } from "react";

/**
 * How many rows of a list or of each column are drawn. Thousands at once take longer than anyone wants
 * to wait. Each part begins with a step, or with nothing when it is in `far`. Starts again when `of`
 * becomes something else.
 */
export function useShown(of: string, step: number, far: ReadonlySet<string>) {
  const [known, setKnown] = useState<{ of: string; counts: Record<string, number> }>({
    of,
    counts: {},
  });
  const counts = known.of === of ? known.counts : {};
  const countIn = (part: string) => counts[part] ?? (far.has(part) ? 0 : step);
  // Several columns can come near at once.
  const show = (part: string, count: number) => {
    setKnown((before) => ({
      of,
      counts: { ...(before.of === of ? before.counts : null), [part]: count },
    }));
  };
  return {
    countIn,
    more: (part: string) => {
      show(part, countIn(part) + step);
    },
    /** Draws as much as it takes to have the one at `index`. */
    reveal: (part: string, index: number) => {
      if (index >= countIn(part)) {
        show(part, index + step);
      }
    },
  };
}
export type Shown = ReturnType<typeof useShown>;
