import { dealsInOrder, noDealFilter } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { salesPath } from "@/features/customers/model/address";
import { dealsQuery } from "@/features/deals/api/queries";
import { DealsWithout } from "@/features/deals/components/deals-without";
import { useFollowUps } from "@/features/deals/hooks/use-follow-ups";
import { IssueView } from "@/features/issues/components/issue-view";
import { useIssueList } from "@/features/issues/hooks/use-issue-list";
import { followUpsPath } from "@/features/issues/model/address";
import { titleOf } from "@/features/issues/model/arrangement";
import { useShell } from "@/hooks/use-shell";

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
