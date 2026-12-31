import { customerOf, issueKey } from "@company/shared";
import type { ArrangedGroup, IssueSummary, Looker, NamedAgent } from "@company/shared";
import { cn } from "cn";
import type { Changed } from "@/features/issues/components/change-dialog";
import { issuePath } from "@/features/issues/model/address";
import type { IssueAddress } from "@/features/issues/model/address";
import type { Ties } from "@/features/issues/model/relations";
import type { Dragging } from "@/hooks/use-drag";
import { useShell } from "@/hooks/use-shell";
import type { Shown } from "@/hooks/use-shown";

export interface Items {
  address: IssueAddress;
  looker: Looker;
  names: ReadonlyMap<string, string>;
  agents: ReadonlyMap<string, NamedAgent>;
  ties: (issue: IssueSummary) => Ties;
  selected: ReadonlySet<string>;
  /** On their way to the server. */
  running: ReadonlySet<string>;
  drag: Dragging<IssueSummary, ArrangedGroup>;
  shown: Shown;
  toggle: (issue: IssueSummary) => void;
  ask: (what: Changed, issues: Array<IssueSummary>) => void;
  assignToMe: (issues: Array<IssueSummary>) => void;
  trash: (issues: Array<IssueSummary>) => void;
  /** To a place among the other issues of its group. */
  place: (issue: IssueSummary, group: ArrangedGroup, index: number) => void;
}

export interface ItemProps {
  issue: IssueSummary;
  index: number;
  group: ArrangedGroup;
  items: Items;
}

/** What a row and a card say about an issue, and what makes them move. */
export function useItem({ issue, group: { key: from }, items }: ItemProps) {
  const { workspace } = useShell();
  const { address, looker, names, agents, selected, running, drag } = items;
  const { id, number, title, assignee, agentId, labelIds, assignment, dealId } = issue;
  const deal = dealId ? names.get(dealId) : undefined;
  const customer = names.get(customerOf(issue, looker) ?? "");
  const mark = drag.over?.group === from && drag.over.mark?.id === id ? drag.over.mark : null;
  return {
    key: issueKey(workspace.issuePrefix, number),
    // The name on the issue can be an old one.
    assignee: assignee ? names.get(assignee.userId) : undefined,
    agent: agentId ? agents.get(agentId) : undefined,
    // Within a project everything here is in it.
    project: assignment && !address.fromProject ? names.get(assignment.projectId) : undefined,
    // On the page of a company nobody has to read who the customer is.
    deal: deal && [address.fromCompany ? undefined : customer, deal].filter(Boolean).join(" · "),
    labelNames: labelIds
      .flatMap((label) => names.get(label) ?? [])
      .toSorted((one, other) => one.localeCompare(other)),
    row: {
      "data-row": id,
      "aria-busy": running.has(id),
      ...drag.item(issue, from, location.origin + issuePath(workspace.id, number)),
    },
    look: cn(
      "group/issue relative",
      (running.has(id) || drag.dragged === id) && "opacity-50",
      mark && "before:absolute before:inset-x-0 before:z-10 before:h-0.5 before:bg-ring",
      mark?.side === "above" && "before:-top-px",
      mark?.side === "below" && "before:-bottom-px",
    ),
    link: {
      to: issuePath(workspace.id, number, address),
      "data-issue": id,
      draggable: false,
      title,
    },
    isSelected: selected.has(id),
  };
}
