import type { IssueSummary } from "@company/shared";
import { useState } from "react";

/** The issues of a list that someone ticked. Whatever leaves the list is let go of, unless `isKept`. */
export function useIssueSelection(all: Array<IssueSummary>, isKept: boolean) {
  const [ids, setIds] = useState<ReadonlySet<string>>(new Set());
  const issues = all.filter(({ id }) => ids.has(id));
  if (issues.length < ids.size && !isKept) {
    setIds(new Set(issues.map(({ id }) => id)));
  }
  return {
    ids,
    issues,
    toggle: ({ id }: IssueSummary) => {
      setIds(new Set(ids.has(id) ? [...ids].filter((each) => each !== id) : [...ids, id]));
    },
    letGo: (done: Array<IssueSummary>) => {
      const gone = new Set(done.map(({ id }) => id));
      setIds((known) => new Set([...known].filter((id) => !gone.has(id))));
    },
    clear: () => {
      setIds(new Set());
    },
  };
}
