import { flat } from "@company/shared";
import type { ArrangedGroup, IssueSummary, KeptView } from "@company/shared";
import type { IssueEdit, RefusedEdit } from "@/features/issues/api/mutations";
import { assignTo } from "@/features/issues/model/changes";
import type { Changed } from "@/features/issues/model/changes";
import type { Within } from "@/features/issues/model/start";
import { useEdits } from "@/features/issues/parts/use-edits";
import { useShell } from "@/hooks/use-shell";
import { useIssueDrag } from "./use-issue-drag.ts";
import type { ShownIssues } from "./use-issue-list.ts";
import { useIssueRows } from "./use-issue-rows.ts";
import { useIssueSelection } from "./use-issue-selection.ts";
import type { Items } from "./use-item.ts";

/** What someone began and has to answer in a dialog. */
export type Asked =
  | { kind: "add"; within?: Within; dealId?: string }
  | { kind: "save view"; kept: KeptView }
  | { kind: "change"; what: Changed; issues: Array<IssueSummary> }
  | { kind: "trash"; issues: Array<IssueSummary> };

const nothing: Array<ArrangedGroup> = [];

/** The issues of a list with everything that someone can do to them: tick, drag and change them. */
export function useIssueItems(
  list: ShownIssues,
  asked: Asked | null,
  onAsk: (asked: Asked) => void,
) {
  const { me } = useShell();
  const { address, looker, names, agents, ties, groups = nothing } = list;
  const { edit, running } = useEdits();
  // While someone puts on labels, an issue that left the list can come right back.
  const isLabelling = asked?.kind === "change" && asked.what === "label";
  const all = flat(groups);
  const selection = useIssueSelection(all, isLabelling);
  const { shown, ...keyboard } = useIssueRows(groups, address);
  /** Afterwards only those of `issues` that were refused stay chosen. */
  const settle = (issues: Array<IssueSummary>, refused: Array<RefusedEdit>) => {
    const kept = new Set(refused.map(({ issue }) => issue.id));
    selection.letGo(issues.filter(({ id }) => !kept.has(id)));
  };
  /** Some of `issues` may need no edit. */
  const change = async (issues: Array<IssueSummary>, edits: Array<IssueEdit>) => {
    settle(issues, await edit(edits));
  };
  const { drag, place, isClosed } = useIssueDrag(list, running, (moved) => {
    void change([moved.issue], [moved]);
  });
  const items: Items = {
    address,
    looker,
    names,
    agents,
    ties,
    selected: selection.ids,
    running,
    drag,
    shown,
    toggle: selection.toggle,
    ask: (what, issues) => {
      if (issues.length > 0) {
        onAsk({ kind: "change", what, issues });
      }
    },
    assignToMe: (issues) => {
      void change(issues, assignTo(issues, me.user.id));
    },
    trash: (issues) => {
      onAsk({ kind: "trash", issues });
    },
    place: (issue, group, index) => {
      place(issue, group.key, group, index);
    },
  };
  return {
    items,
    groups,
    isEmpty: all.length === 0,
    selection,
    keyboard,
    isClosed,
    change,
    settle,
    /** Without letting go of any. */
    label: edit,
  };
}
