import { useReducer } from "react";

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
  interface Written {
    on: It;
    values: Values;
  }
  /** Each change gets what is written and the newest version of that moment, also when it comes late. */
  const [written, change] = useReducer(
    (later: Written | null, next: (later: Written | null, newest: It) => Written | null) =>
      next(later, now),
    null,
  );
  const editIn = (draft: Written | null, newest: It) =>
    draft && ![draft.on, newest].some((known) => isSame(draft.values, valuesOf(known)))
      ? draft
      : null;
  const edit = editIn(written, now);
  return {
    from: edit?.on ?? now,
    values: edit?.values ?? valuesOf(now),
    isUnsaved: edit !== null,
    isBehind: edit !== null && isNewer(now, edit.on),
    /** What comes after a wait, such as a file, needs a function of what is written by then. */
    write: (part: Partial<Values> | ((values: Values) => Partial<Values>)) => {
      change((later, newest) => {
        const { on, values } = editIn(later, newest) ?? { on: newest, values: valuesOf(newest) };
        return { on, values: { ...values, ...(typeof part === "function" ? part(values) : part) } };
      });
    },
    forget: () => {
      change(() => null);
    },
    /**
     * Call it when a save begins. Something that was changed and put back is no edit any more, so it
     * must not come back on top of what is saved.
     */
    send: () => {
      change(editIn);
    },
    /** Forgets what was sent. Something written since `send` stays. */
    settle: (saved: It, sent: Values) => {
      change((later) => (later && !isSame(later.values, sent) ? { ...later, on: saved } : null));
    },
  };
}
