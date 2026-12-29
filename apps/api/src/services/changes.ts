import { Problem } from "./problem.ts";

/** Whether to save `to`. Refuses when it is neither that nor what the caller saw. */
export function differs<Value>(now: Value, from: Value, to: Value): boolean {
  if (now === to) {
    return false;
  }
  if (now !== from) {
    throw new Problem("changed_elsewhere");
  }
  return true;
}

const isSame = (one: Array<string>, other: Array<string>) =>
  one.length === other.length && one.every((id, index) => id === other[index]);
/** Whether to save this order. Refuses one that has not each of them once. */
export function isMoved(
  rows: Array<{ id: string }>,
  from: Array<string>,
  to: Array<string>,
): boolean {
  const now = rows.map(({ id }) => id);
  if (isSame(now, to)) {
    return false;
  }
  if (!isSame(now, from)) {
    throw new Problem("changed_elsewhere");
  }
  if (!isSame(now.toSorted(), to.toSorted())) {
    throw new Problem("invalid");
  }
  return true;
}
