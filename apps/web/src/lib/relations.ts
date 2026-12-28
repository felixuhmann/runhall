import { isOpen } from "@company/shared";
import type { IssueSummary } from "@company/shared";

/** How much of some work is done. What is canceled or a duplicate does not count. */
export function progressOf(issues: Array<Pick<IssueSummary, "status">>) {
  const counted = issues.filter(({ status }) => status !== "canceled" && status !== "duplicate");
  return { done: counted.filter(({ status }) => status === "done").length, of: counted.length };
}

/** For each number the issues that point there. */
function pointing(all: Array<IssueSummary>, targetsOf: (issue: IssueSummary) => Array<number>) {
  const sources = new Map<number, Array<IssueSummary>>();
  for (const issue of all) {
    for (const target of targetsOf(issue)) {
      const others = sources.get(target);
      if (others) {
        others.push(issue);
      } else {
        sources.set(target, [issue]);
      }
    }
  }
  return (number: number) => sources.get(number) ?? [];
}
const childrenIn = (all: Array<IssueSummary>) =>
  pointing(all, ({ parent }) => (parent === null ? [] : [parent]));

export interface Ties {
  children: Array<IssueSummary>;
  /** What an open issue still waits for. */
  blockers: Array<IssueSummary>;
}

/**
 * What other issues are to an issue. An issue only knows where it points itself, so this needs all of
 * them, before any filter.
 */
export function tiesIn(all: Array<IssueSummary>): (issue: IssueSummary) => Ties {
  const childrenOf = childrenIn(all);
  const blockersOf = pointing(all, ({ status, pointsTo }) =>
    isOpen(status)
      ? pointsTo.filter(({ kind }) => kind === "blocks").map(({ number }) => number)
      : [],
  );
  return ({ number, status }) => ({
    children: childrenOf(number),
    blockers: isOpen(status) ? blockersOf(number) : [],
  });
}

/** The issue itself and everything below it. */
export function withinIssue(all: Array<IssueSummary>, number: number): ReadonlySet<number> {
  const within = new Set([number]);
  const childrenOf = childrenIn(all);
  // A set also hands out what is added while it is read.
  for (const each of within) {
    for (const child of childrenOf(each)) {
      within.add(child.number);
    }
  }
  return within;
}
