import { customerKind } from "@company/shared";
import type { SalesKind, Workspace } from "@company/shared";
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
import { useSalesCounts } from "@/app/shell/use-sales-counts";
import { NavItem, PanelGroup } from "@/components/common/panel-nav";
import { SidebarContent, SidebarFooter, SidebarMenu } from "@/components/ui/sidebar";
import { useCustomerView } from "@/features/customers/hooks/use-customer-address";
import {
  customerViewName,
  customersPath,
  renewalsPath,
  reportsPath,
  salesTrashPath,
  views as lists,
} from "@/features/customers/model/address";
import { dealsQuery } from "@/features/deals/api/queries";
import { useDealAddress } from "@/features/deals/hooks/use-deal-address";
import { dealListName, dealsPath, endedView, noViews } from "@/features/deals/model/address";
import { stateIcon } from "@/features/deals/parts/icons";
import { useIssueAddress } from "@/features/issues/hooks/use-issue-address";
import { followUpsPath } from "@/features/issues/model/address";
import { ViewsGroup } from "@/features/views/parts/views-group";

const iconOfAll: Record<SalesKind, LucideIcon> = {
  deal: Handshake,
  company: Building2,
  contact: Users,
};
const followUpLook = {
  all: { label: "Follow-ups", icon: ListTodo },
  mine: { label: "My follow-ups", icon: CircleUserRound },
};
type Counts = ReturnType<typeof useSalesCounts>;

/** A screen with an address of its own and nothing below it. */
function ScreenItem({
  label,
  to,
  icon: Icon,
  count,
}: {
  label: string;
  to: string;
  icon: LucideIcon;
  count?: number | undefined;
}) {
  const { pathname } = useLocation();
  return (
    <NavItem
      label={label}
      to={to}
      icon={<Icon aria-hidden />}
      isActive={pathname === to}
      count={count}
    />
  );
}

/** Everything of one kind, and what the person is responsible for. */
function Lists({
  workspaceId,
  kind,
  isOther = false,
  counts,
}: {
  workspaceId: string;
  kind: SalesKind;
  /** Another list of this kind is open, such as a saved view. */
  isOther?: boolean;
  counts: Counts;
}) {
  const { pathname } = useLocation();
  const shown = useCustomerView();
  const isHere = pathname.startsWith(customersPath(workspaceId, kind)) && !isOther;
  return lists.map((view) => {
    const Icon = view === "all" ? iconOfAll[kind] : CircleUserRound;
    return (
      <NavItem
        key={view}
        label={customerViewName[kind][view]}
        to={customersPath(workspaceId, kind, view)}
        icon={<Icon aria-hidden />}
        isActive={isHere && shown === view}
        count={counts.inList(kind, view)}
      />
    );
  });
}

function FollowUps({ workspaceId, counts }: { workspaceId: string; counts: Counts }) {
  const { address } = useIssueAddress();
  return lists.map((view) => {
    const { label, icon: Icon } = followUpLook[view];
    return (
      <NavItem
        key={view}
        label={label}
        to={followUpsPath(workspaceId, view)}
        icon={<Icon aria-hidden />}
        isActive={address.fromSales && address.view === view}
        count={counts.followUps(view)}
      />
    );
  });
}

export function SalesPanel({ workspace: { id: workspaceId } }: { workspace: Workspace }) {
  const { data: list } = useQuery(dealsQuery(workspaceId));
  const views = list?.views ?? noViews;
  const { pathname } = useLocation();
  const { address, isThere, keep } = useDealAddress(views);
  const counts = useSalesCounts(list);
  const isInDeals = pathname.startsWith(customersPath(workspaceId, "deal"));
  const saved = isInDeals ? address.saved : null;
  const ended = isInDeals && saved === null ? endedView(address) : null;
  return (
    <>
      <SidebarContent>
        <PanelGroup>
          <Lists
            workspaceId={workspaceId}
            kind="deal"
            isOther={ended !== null || saved !== null}
            counts={counts}
          />
          <FollowUps workspaceId={workspaceId} counts={counts} />
          <ScreenItem
            label="Renewals"
            to={renewalsPath(workspaceId)}
            icon={Repeat}
            count={counts.renewals}
          />
          {(["won", "lost"] as const).map((state) => {
            const Icon = stateIcon[state];
            return (
              <NavItem
                key={state}
                label={dealListName({ view: "all", state: [state], saved: null })}
                to={dealsPath(workspaceId, { state: [state] })}
                icon={<Icon aria-hidden />}
                isActive={ended === state}
                count={counts.withState(state)}
              />
            );
          })}
        </PanelGroup>
        {customerKind.options.map((kind) => (
          <PanelGroup key={kind}>
            <Lists workspaceId={workspaceId} kind={kind} counts={counts} />
          </PanelGroup>
        ))}
        <PanelGroup>
          <ScreenItem label="Reports" to={reportsPath(workspaceId)} icon={ChartColumn} />
        </PanelGroup>
        {isInDeals || views.length > 0 ? (
          <ViewsGroup
            title="Views of deals"
            views={views}
            open={saved}
            pathOf={(id) => dealsPath(workspaceId, { saved: id })}
            countOf={counts.inView}
            keep={isInDeals && isThere ? keep : null}
          />
        ) : null}
      </SidebarContent>
      <SidebarFooter>
        <SidebarMenu>
          <ScreenItem label="Trash" to={salesTrashPath(workspaceId)} icon={Trash2} />
        </SidebarMenu>
      </SidebarFooter>
    </>
  );
}
