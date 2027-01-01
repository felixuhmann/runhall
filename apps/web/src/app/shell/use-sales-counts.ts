import { dealsInOrder, toRenew } from "@company/shared";
import type { DealState, DealSummary, IssueSummary, SalesKind } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { companiesQuery, contactsQuery } from "@/features/customers/api/queries";
import { customersIn } from "@/features/customers/model/address";
import type { View } from "@/features/customers/model/address";
import { dealsQuery } from "@/features/deals/api/queries";
import { useFollowUps } from "@/features/deals/hooks/use-follow-ups";
import { dealFiltersOf } from "@/features/deals/model/address";
import { useShell, useToday } from "@/hooks/use-shell";

/** How many each list of the sales panel holds, or undefined while that is not known. */
export function useSalesCounts() {
  const { me, workspace } = useShell();
  const today = useToday();
  const { data: company } = useQuery(companiesQuery(workspace.id));
  const { data: contact } = useQuery(contactsQuery(workspace.id));
  const { data: { deals, views } = {} } = useQuery(dealsQuery(workspace.id));
  const { followUps } = useFollowUps();
  const openFollowUps = [...followUps.values()].flat();
  const isMine = ({ assignee }: Pick<IssueSummary, "assignee">) => assignee?.userId === me.user.id;
  const withState = (state: DealState) => deals?.filter((deal) => deal.state === state);
  const rows = { company, contact, deal: withState("open") };
  return {
    inList: (kind: SalesKind, view: View) => {
      const all: Array<Pick<DealSummary, "owner">> | undefined = rows[kind];
      return all && customersIn(view, all, me.user.id).length;
    },
    followUps: (view: View) =>
      (view === "all" ? openFollowUps : openFollowUps.filter(isMine)).length,
    withState: (state: DealState) => withState(state)?.length,
    renewals: deals && toRenew(deals, "due", today).length,
    inView: (id: string) => {
      const view = views?.find((each) => each.id === id);
      const looker = { me: me.user.id, today, followUps };
      return (
        deals && view && dealsInOrder(deals, dealFiltersOf(view.settings), "name", looker).length
      );
    },
  };
}
