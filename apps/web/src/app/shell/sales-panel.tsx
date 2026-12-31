import { customerKind, dealsInOrder, toRenew } from "@company/shared";
import type { DealSummary, Me, SalesKind, Workspace } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import {
  Building2,
  ChartColumn,
  CircleUserRound,
  Handshake,
  ListTodo,
  Repeat,
  Trash2,
  Users,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useLocation } from "react-router";
import { NavItem, PanelGroup } from "@/components/common/panel-nav";
import { SidebarContent, SidebarFooter, SidebarMenu } from "@/components/ui/sidebar";
import { companiesQuery, contactsQuery } from "@/features/customers/api/queries";
import { useCustomerView } from "@/features/customers/hooks/use-customer-address";
import {
  customerViewName,
  customersIn,
  customersPath,
  renewalsPath,
  reportsPath,
  salesTrashPath,
} from "@/features/customers/model/address";
import type { View } from "@/features/customers/model/address";
import { dealsQuery } from "@/features/deals/api/queries";
import { useDealAddress } from "@/features/deals/hooks/use-deal-address";
import { useFollowUps } from "@/features/deals/hooks/use-follow-ups";
import { dealFiltersOf, dealListName, dealsPath, endedView } from "@/features/deals/model/address";
import { stateIcon } from "@/features/deals/parts/icons";
import { useIssueAddress } from "@/features/issues/hooks/use-issue-address";
import { followUpsPath } from "@/features/issues/model/address";
import { ViewsGroup } from "@/features/views/parts/views-group";
import { useToday } from "@/hooks/use-shell";

const icons: Record<SalesKind, Record<View, LucideIcon>> = {
  deal: { all: Handshake, mine: CircleUserRound },
  company: { all: Building2, mine: CircleUserRound },
  contact: { all: Users, mine: CircleUserRound },
};

export function SalesPanel({ me, workspace }: { me: Me; workspace: Workspace }) {
  const { data: company } = useQuery(companiesQuery(workspace.id));
  const { data: contact } = useQuery(contactsQuery(workspace.id));
  const { data: { deals: deal, views } = {} } = useQuery(dealsQuery(workspace.id));
  const shown = useCustomerView();
  const { pathname } = useLocation();
  const { address: dealAddress, isThere, keep } = useDealAddress(views);
  const today = useToday();
  const inDeals = pathname.startsWith(customersPath(workspace.id, "deal"));
  const saved = inDeals ? dealAddress.saved : null;
  const ended = inDeals && saved === null ? endedView(dealAddress) : null;
  const rows = { company, contact, deal: deal?.filter(({ state }) => state === "open") };
  const count = (kind: SalesKind, view: View) => {
    const all: Array<Pick<DealSummary, "owner">> | undefined = rows[kind];
    return all && customersIn(view, all, me.user.id).length;
  };
  const { followUps } = useFollowUps();
  const open = [...followUps.values()].flat();
  const followUpViews = [
    { view: "all", label: "Follow-ups", icon: ListTodo, issues: open },
    {
      view: "mine",
      label: "My follow-ups",
      icon: CircleUserRound,
      issues: open.filter(({ assignee }) => assignee?.userId === me.user.id),
    },
  ] as const;
  const countIn = (id: string) => {
    const view = views?.find((each) => each.id === id);
    return (
      deal &&
      view &&
      dealsInOrder(deal, dealFiltersOf(view.settings), "name", {
        me: me.user.id,
        today,
        followUps,
      }).length
    );
  };
  const { address } = useIssueAddress();
  const endedItems = (["won", "lost"] as const).map((state) => {
    const Icon = stateIcon[state];
    return (
      <NavItem
        key={state}
        label={dealListName({ view: "all", state: [state], saved: null })}
        to={dealsPath(workspace.id, { state: [state] })}
        icon={<Icon aria-hidden />}
        isActive={ended === state}
        count={deal?.filter((each) => each.state === state).length}
      />
    );
  });
  const renewals = (
    <NavItem
      label="Renewals"
      to={renewalsPath(workspace.id)}
      icon={<Repeat aria-hidden />}
      isActive={pathname === renewalsPath(workspace.id)}
      count={deal && toRenew(deal, "due", today).length}
    />
  );
  return (
    <>
      <SidebarContent>
        {(["deal", ...customerKind.options] as const).map((kind) => (
          <PanelGroup key={kind}>
            {(["all", "mine"] as const).map((view) => {
              const Icon = icons[kind][view];
              return (
                <NavItem
                  key={view}
                  label={customerViewName[kind][view]}
                  to={customersPath(workspace.id, kind, view)}
                  icon={<Icon aria-hidden />}
                  isActive={
                    pathname.startsWith(customersPath(workspace.id, kind)) &&
                    shown === view &&
                    (kind !== "deal" || (ended === null && saved === null))
                  }
                  count={count(kind, view)}
                />
              );
            })}
            {kind === "deal"
              ? followUpViews.map(({ view, label, icon: Icon, issues }) => (
                  <NavItem
                    key={label}
                    label={label}
                    to={followUpsPath(workspace.id, view)}
                    icon={<Icon aria-hidden />}
                    isActive={address.fromSales && address.view === view}
                    count={issues.length}
                  />
                ))
              : null}
            {kind === "deal" ? renewals : null}
            {kind === "deal" ? endedItems : null}
          </PanelGroup>
        ))}
        <PanelGroup>
          <NavItem
            label="Reports"
            to={reportsPath(workspace.id)}
            icon={<ChartColumn aria-hidden />}
            isActive={pathname === reportsPath(workspace.id)}
          />
        </PanelGroup>
        {inDeals || (views && views.length > 0) ? (
          <ViewsGroup
            title="Views of deals"
            views={views ?? []}
            open={saved}
            pathOf={(id) => dealsPath(workspace.id, { saved: id })}
            countOf={countIn}
            keep={inDeals && isThere ? keep : null}
          />
        ) : null}
      </SidebarContent>
      <SidebarFooter>
        <SidebarMenu>
          <NavItem
            label="Trash"
            to={salesTrashPath(workspace.id)}
            icon={<Trash2 aria-hidden />}
            isActive={pathname === salesTrashPath(workspace.id)}
          />
        </SidebarMenu>
      </SidebarFooter>
    </>
  );
}
