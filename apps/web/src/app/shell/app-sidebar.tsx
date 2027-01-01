import type { Me, Workspace } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { SearchMenu } from "@/app/search/search-menu";
import { NewAgent } from "@/app/shell/agents-panel";
import { AreaRail, railItemClass } from "@/app/shell/area-rail";
import { areaAt, areas } from "@/app/shell/areas";
import { WorkspaceMenu } from "@/app/shell/workspace-menu";
import { PanelEdge } from "@/components/common/panel-edge";
import { Sidebar, SidebarHeader, useSidebar } from "@/components/ui/sidebar";
import { AccountMenu } from "@/features/account/parts/account-frame";
import { NewAgentDialog } from "@/features/agents/components/new-agent-dialog";
import { agentPath } from "@/features/agents/model/address";
import { inboxQuery } from "@/features/inbox/api/queries";
import { useNotifier } from "@/features/inbox/hooks/notifications";
import type { Panel } from "@/hooks/use-panel";

/** A rail with one icon per area, and next to it what the open area holds. */
export function AppSidebar({
  me,
  workspace,
  panel,
}: {
  me: Me;
  workspace: Workspace;
  panel: Panel;
}) {
  const { pathname, search: params } = useLocation();
  const { setOpenMobile } = useSidebar();
  const navigate = useNavigate();
  const [isSearching, setIsSearching] = useState(false);
  const [isAdding, setIsAdding] = useState(false);
  const base = `/w/${workspace.id}`;
  const { id: openId, title, Panel: AreaPanel } = areaAt(base, pathname);
  const inbox = useQuery(inboxQuery(workspace.id));
  useNotifier(me.user.id, workspace, inbox.data?.waiting);
  useEffect(() => {
    setOpenMobile(false);
  }, [pathname, params, setOpenMobile]);
  return (
    <>
      <Sidebar variant="inset" collapsible="icon" className="group-data-[state=expanded]:pr-0">
        <div className="flex h-full min-h-0 overflow-hidden">
          <AreaRail
            header={<WorkspaceMenu me={me} workspace={workspace} />}
            links={areas.map(({ id, title: label, icon }) => ({
              to: `${base}/${id}`,
              label,
              icon,
              isActive: id === openId,
              waiting: id === "inbox" ? (inbox.data?.waiting.length ?? 0) : 0,
            }))}
            footer={
              <AccountMenu
                me={me}
                trigger={<button type="button" className={railItemClass} />}
                settingsPath={`${base}/settings`}
                isCompact
              />
            }
          />
          <div className="flex min-w-0 flex-1 flex-col border-l border-sidebar-border bg-background group-data-[collapsible=icon]:hidden md:w-[calc(var(--sidebar-width)-4rem)] md:flex-none md:rounded-l-xl md:border">
            <SidebarHeader className="h-14 flex-row items-center justify-between px-4 py-0">
              <h2 className="truncate text-base font-semibold tracking-tight">{title}</h2>
              {openId === "agents" ? (
                <NewAgent
                  workspace={workspace}
                  onClick={() => {
                    setOpenMobile(false);
                    setIsAdding(true);
                  }}
                />
              ) : null}
            </SidebarHeader>
            <AreaPanel
              me={me}
              workspace={workspace}
              onSearch={() => {
                setOpenMobile(false);
                setIsSearching(true);
              }}
            />
          </div>
        </div>
        <PanelEdge label="sidebar" side="left" panel={panel} />
      </Sidebar>
      {/* Outside, because on a phone the sidebar goes away when it closes. */}
      <SearchMenu workspaceId={workspace.id} isOpen={isSearching} onOpenChange={setIsSearching} />
      <NewAgentDialog
        isOpen={isAdding}
        onOpenChange={setIsAdding}
        onCreated={({ id }) => void navigate(agentPath(workspace.id, id))}
      />
    </>
  );
}
