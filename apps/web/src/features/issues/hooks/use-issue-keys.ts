import { changeKeys } from "@/features/issues/model/changes";
import { useKeys } from "@/hooks/use-keys";
import type { useIssueItems } from "./use-issue-items.ts";

/** The keys of a list or a board of issues. They change those that are ticked, or the one in focus. */
export function useIssueKeys(
  { items, selection, keyboard: { focused, move } }: ReturnType<typeof useIssueItems>,
  {
    onAdd,
    onFilter,
    onSwitchLayout,
  }: { onAdd: () => void; onFilter: () => void; onSwitchLayout: () => void },
) {
  const targets = () => {
    if (selection.issues.length > 0) {
      return selection.issues;
    }
    const issue = focused();
    return issue ? [issue] : [];
  };
  useKeys({
    c: onAdd,
    j: () => {
      move(1);
    },
    k: () => {
      move(-1);
    },
    x: () => {
      const issue = focused();
      if (issue) {
        selection.toggle(issue);
      }
    },
    ...changeKeys((what) => {
      items.ask(what, targets());
    }),
    i: () => {
      items.assignToMe(targets());
    },
    f: onFilter,
    v: onSwitchLayout,
    Escape: selection.clear,
  });
}
