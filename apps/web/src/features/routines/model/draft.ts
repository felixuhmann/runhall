import { changedIn } from "./form.ts";
import type { RoutineValues } from "./form.ts";

type Some = Partial<RoutineValues>;

/** What someone writes over a routine that others can change meanwhile. */
export interface RoutineDraft {
  /** The version that they began with. */
  revision: number;
  /** What stood in each field before they changed it. */
  began: Some;
  changes: Some;
}
export const noDraft = (revision: number): RoutineDraft => ({ revision, began: {}, changes: {} });

const only = (values: Some, isKept: (key: string) => boolean): Some =>
  Object.fromEntries(Object.entries(values).filter(([key]) => isKept(key)));

/** Only what differs from what they began with. What they changed back is no longer theirs. */
const theirsIn = (now: RoutineValues, { began, changes }: RoutineDraft) =>
  changedIn({ ...now, ...began }, changes);

/** What of theirs is not saved. */
export const writtenIn = (now: RoutineValues, draft: RoutineDraft): Some =>
  changedIn(now, theirsIn(now, draft));

/** What stands in the form: theirs, over the routine as it is now. */
export function shownWith(now: RoutineValues, draft: RoutineDraft): RoutineValues {
  const theirs = theirsIn(now, draft);
  const other = changedIn(now, draft.changes);
  // One that says the same as now stays as they typed it, such as with a space at the end.
  return { ...now, ...only(draft.changes, (key) => key in theirs || !(key in other)) };
}

export function withChange(
  { now, revision }: { now: RoutineValues; revision: number },
  draft: RoutineDraft,
  change: Some,
): RoutineDraft {
  const isUnsaved = Object.keys(writtenIn(now, draft)).length > 0;
  const kept = isUnsaved ? draft : noDraft(revision);
  const theirs = theirsIn(now, kept);
  return {
    revision: kept.revision,
    began: {
      ...kept.began,
      ...only(now, (key) => key in change && !(key in theirs)),
    },
    changes: { ...kept.changes, ...change },
  };
}
