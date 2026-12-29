import { dealsInOrder, noDealFilter } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { DealsWithout } from "@/components/sales/deals-without";
import { useFollowUps } from "@/hooks/use-follow-ups";
import { useIssueList } from "@/hooks/use-issue-list";
import { useShell } from "@/hooks/use-shell";
import { salesPath } from "@/lib/customers";
import { followUpsPath, titleOf } from "@/lib/issues";
import { dealsQuery } from "@/lib/queries";
import { IssueView } from "@/routes/issues";

/** What to do next in all deals, and the deals where nobody knows. */
export function FollowUpsScreen() {
  const { workspace } = useShell();
  const list = useIssueList();
  const { address, looker } = list;
  const { followUps } = useFollowUps();
  const { data } = useQuery(dealsQuery(workspace.id));
  const isMine = address.view === "mine";
  const without = dealsInOrder(
    data?.deals ?? [],
    [{ ...noDealFilter, followUp: ["none"], owner: isMine ? ["me"] : [] }],
    "closes",
    { ...looker, followUps },
  );
  return (
    <IssueView
      key={address.view}
      list={list}
      frame={{
        title: titleOf(address, undefined),
        trail: [
          { label: "Sales", to: salesPath(workspace.id) },
          ...(isMine ? [{ label: "Follow-ups", to: followUpsPath(workspace.id, "all") }] : []),
        ],
        end: (add) =>
          without.length > 0 ? (
            <DealsWithout deals={without} isBoard={address.layout === "board"} onAdd={add} />
          ) : null,
      }}
    />
  );
}
