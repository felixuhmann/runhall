import { VIEW_FILTER, byId, matchesAll, viewSettings } from "@company/shared";
import type { IssueFilter, IssueView, Me, ViewSettings, Workspace } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Bookmark, CircleDashed, CircleUserRound, Layers, Plus, Trash2, Zap } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useMemo, useState } from "react";
import { Link } from "react-router";
import { SaveViewDialog } from "@/components/issues/view-actions";
import {
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupAction,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar";
import {
  arrangementOf,
  isWithin,
  issuesPath,
  lookerAt,
  useIssueAddress,
  viewName,
} from "@/lib/issues";
import type { IssueAddress } from "@/lib/issues";
import { issuesQuery } from "@/lib/queries";

const views: Array<{ view: IssueView; icon: LucideIcon }> = [
  { view: "mine", icon: CircleUserRound },
  { view: "active", icon: Zap },
  { view: "backlog", icon: CircleDashed },
  { view: "all", icon: Layers },
];

export function IssuesPanel({ me, workspace }: { me: Me; workspace: Workspace }) {
  const { data, dataUpdatedAt } = useQuery(issuesQuery(workspace.id));
  const { address, isThere } = useIssueAddress(data?.views);
  const [saving, setSaving] = useState<ViewSettings | null>(null);
  const { me: userId, today } = lookerAt(me, workspace, dataUpdatedAt);
  const counts = useMemo(() => {
    const looker = {
      me: userId,
      today,
      projects: byId(data?.projects ?? []),
      deals: byId(data?.deals ?? []),
    };
    const countIn = (filters: Array<IssueFilter>) =>
      data?.issues.filter((issue) => matchesAll(issue, filters, looker)).length;
    return new Map([
      ...views.map(({ view }) => [view, countIn([VIEW_FILTER[view]])] as const),
      ...(data?.views ?? []).map(
        ({ id, settings }) => [id, countIn(arrangementOf(settings).filters)] as const,
      ),
    ]);
  }, [data, userId, today]);
  const { group, order, layout, saved } = address;
  /** Another view keeps how issues are shown and lets go of the filters. */
  const link = (view: IssueAddress["view"]) => ({
    name: viewName[view],
    to: issuesPath(workspace.id, { view, group, order, layout }),
    isActive: address.view === view && saved === null && !isWithin(address),
  });
  return (
    <>
      <SidebarContent>
        <SidebarGroup className="py-1">
          <SidebarMenu>
            {views.map(({ view, icon }) => (
              <ViewItem key={view} {...link(view)} icon={icon} count={counts.get(view)} />
            ))}
          </SidebarMenu>
        </SidebarGroup>
        <SidebarGroup>
          <SidebarGroupLabel>Views</SidebarGroupLabel>
          {isThere && !isWithin(address) && address.view !== "trash" ? (
            <SidebarGroupAction
              title="Save view"
              aria-label="Save view"
              onClick={() => {
                setSaving(viewSettings.parse(address));
              }}
            >
              <Plus aria-hidden />
            </SidebarGroupAction>
          ) : null}
          <SidebarMenu aria-label="Views">
            {data?.views.map(({ id, name }) => (
              <ViewItem
                key={id}
                name={name}
                to={issuesPath(workspace.id, { saved: id })}
                isActive={saved === id}
                icon={Bookmark}
                count={counts.get(id)}
              />
            ))}
          </SidebarMenu>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter>
        <SidebarMenu>
          <ViewItem {...link("trash")} icon={Trash2} />
        </SidebarMenu>
      </SidebarFooter>
      {saving ? (
        <SaveViewDialog
          settings={saving}
          onClose={() => {
            setSaving(null);
          }}
        />
      ) : null}
    </>
  );
}

/** Stays marked while an issue is open that someone found in it. */
function ViewItem({
  name,
  to,
  isActive,
  icon: Icon,
  count,
}: {
  name: string;
  to: string;
  isActive: boolean;
  icon: LucideIcon;
  count?: number | undefined;
}) {
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        isActive={isActive}
        className="pr-10"
        title={name}
        render={<Link to={to} aria-current={isActive ? "page" : undefined} />}
      >
        <Icon aria-hidden />
        <span>{name}</span>
      </SidebarMenuButton>
      {count === undefined ? null : <SidebarMenuBadge>{count}</SidebarMenuBadge>}
    </SidebarMenuItem>
  );
}
