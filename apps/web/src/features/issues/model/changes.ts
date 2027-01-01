import type { ChangeIssueInput, IssueSummary } from "@company/shared";

export type Changed =
  | "status"
  | "priority"
  | "assignee"
  | "label"
  | "project"
  | "deal"
  | "customer";

interface Change {
  what: Changed;
  words: string;
  shortcut: string;
  /** What the browser calls it. Capital with Shift. */
  key: string;
}
/** What a menu, the bar of a selection and a key can change, in their order. */
export const changes: Array<Change> = [
  { what: "status", words: "Status", shortcut: "S", key: "s" },
  { what: "priority", words: "Priority", shortcut: "P", key: "p" },
  { what: "assignee", words: "Assignee", shortcut: "A", key: "a" },
  { what: "label", words: "Labels", shortcut: "L", key: "l" },
  { what: "project", words: "Project", shortcut: "Shift+P", key: "P" },
  { what: "deal", words: "Deal", shortcut: "Shift+D", key: "D" },
  { what: "customer", words: "Customer", shortcut: "Shift+C", key: "C" },
];
export const changeKeys = (ask: (what: Changed) => void) =>
  Object.fromEntries(
    changes.map(({ what, key }) => [
      key,
      () => {
        ask(what);
      },
    ]),
  );

/** What gives these issues to someone. Those that they have already need no change. */
export const assignTo = (issues: Array<IssueSummary>, userId: string) =>
  issues.flatMap((issue): Array<{ issue: IssueSummary; input: ChangeIssueInput }> => {
    const from = issue.assignee?.userId ?? null;
    return from === userId ? [] : [{ issue, input: { property: "assignee", from, to: userId } }];
  });
