import { useState } from "react";

/**
 * What someone writes over the newest version of something, and that thing as it was when they began.
 * Nothing is unsaved while it says the same as either.
 */
export function useVersionedDraft<It, Values extends object>({
  now,
  valuesOf,
  isSame,
  isNewer,
}: {
  now: It;
  valuesOf: (it: It) => Values;
  isSame: (one: Values, other: Values) => boolean;
  /** Whether someone else saved something since they began. */
  isNewer: (now: It, seen: It) => boolean;
}) {
  const [written, setWritten] = useState<{ on: It; values: Values } | null>(null);
  const edit =
    written && ![written.on, now].some((known) => isSame(written.values, valuesOf(known)))
      ? written
      : null;
  const from = edit?.on ?? now;
  const values = edit?.values ?? valuesOf(now);
  return {
    from,
    values,
    isUnsaved: edit !== null,
    isBehind: edit !== null && isNewer(now, edit.on),
    write: (part: Partial<Values>) => {
      setWritten({ on: from, values: { ...values, ...part } });
    },
    forget: () => {
      setWritten(null);
    },
    /** Forgets what was sent. Something written while it was being saved stays. */
    settle: (saved: It, sent: Values) => {
      setWritten((later) =>
        later && !isSame(later.values, sent) ? { ...later, on: saved } : null,
      );
    },
  };
}
