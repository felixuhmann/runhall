import { customerKind, toRenew } from "@company/shared";
import type { DealSummary, Me, SalesKind, Workspace } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import {
  Building2,
  CircleUserRound,
  Handshake,
  ListTodo,
  Repeat,
  Trash2,
  Users,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useLocation } from "react-router";
import { stateIcon } from "@/components/sales/icons";
import { PanelItem } from "@/components/shell/panel-item";
import { SidebarContent, SidebarFooter, SidebarGroup, SidebarMenu } from "@/components/ui/sidebar";
import { useFollowUps } from "@/hooks/use-follow-ups";
import {
  customerViewName,
  customersIn,
  customersPath,
  renewalsPath,
  salesTrashPath,
  useCustomerView,
} from "@/lib/customers";
import type { View } from "@/lib/customers";
import { dealListName, dealsPath, endedView, useDealAddress } from "@/lib/deals";
import { useToday } from "@/hooks/use-shell";
import { followUpsPath, useIssueAddress } from "@/lib/issues";
import { companiesQuery, contactsQuery, dealsQuery } from "@/lib/queries";

const icons: Record<SalesKind, Record<View, LucideIcon>> = {
  deal: { all: Handshake, mine: CircleUserRound },
  company: { all: Building2, mine: CircleUserRound },
  contact: { all: Users, mine: CircleUserRound },
};

export function SalesPanel({ me, workspace }: { me: Me; workspace: Workspace }) {
  const { data: company } = useQuery(companiesQuery(workspace.id));
  const { data: contact } = useQuery(contactsQuery(workspace.id));
  const { data: { deals: deal } = {} } = useQuery(dealsQuery(workspace.id));
  const shown = useCustomerView();
  const { pathname } = useLocation();
  const [dealAddress] = useDealAddress();
  const today = useToday();
  const inDeals = pathname.startsWith(customersPath(workspace.id, "deal"));
  const ended = inDeals ? endedView(dealAddress) : null;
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
  const { address } = useIssueAddress();
  const endedItems = (["won", "lost"] as const).map((state) => (
    <PanelItem
      key={state}
      label={dealListName({ view: "all", state: [state] })}
      to={dealsPath(workspace.id, { state: [state] })}
      icon={stateIcon[state]}
      isActive={ended === state}
      count={deal?.filter((each) => each.state === state).length}
    />
  ));
  const renewals = (
    <PanelItem
      label="Renewals"
      to={renewalsPath(workspace.id)}
      icon={Repeat}
      isActive={pathname === renewalsPath(workspace.id)}
      count={deal && toRenew(deal, "due", today).length}
    />
  );
  return (
    <>
      <SidebarContent>
        {(["deal", ...customerKind.options] as const).map((kind) => (
          <SidebarGroup key={kind} className="py-1">
            <SidebarMenu>
              {(["all", "mine"] as const).map((view) => (
                <PanelItem
                  key={view}
                  label={customerViewName[kind][view]}
                  to={customersPath(workspace.id, kind, view)}
                  icon={icons[kind][view]}
                  isActive={
                    pathname.startsWith(customersPath(workspace.id, kind)) &&
                    shown === view &&
                    ended === null
                  }
                  count={count(kind, view)}
                />
              ))}
              {kind === "deal"
                ? followUpViews.map(({ view, label, icon, issues }) => (
                    <PanelItem
                      key={label}
                      label={label}
                      to={followUpsPath(workspace.id, view)}
                      icon={icon}
                      isActive={address.fromSales && address.view === view}
                      count={issues.length}
                    />
                  ))
                : null}
              {kind === "deal" ? renewals : null}
              {kind === "deal" ? endedItems : null}
            </SidebarMenu>
          </SidebarGroup>
        ))}
      </SidebarContent>
      <SidebarFooter>
        <SidebarMenu>
          <PanelItem
            label="Trash"
            to={salesTrashPath(workspace.id)}
            icon={Trash2}
            isActive={pathname === salesTrashPath(workspace.id)}
          />
        </SidebarMenu>
      </SidebarFooter>
    </>
  );
}
