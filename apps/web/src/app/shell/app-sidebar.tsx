import { can } from "@company/shared";
import type { Me, Workspace } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import {
  Blocks,
  BookOpen,
  Bot,
  Box,
  ChartColumn,
  Check,
  CircleDot,
  Clock,
  Cpu,
  Handshake,
  Inbox,
  Package,
  Plug,
  Plus,
  Search,
  Server,
  Settings,
  SlidersHorizontal,
  Tag,
  Trash2,
  UserPlus,
  Users,
} from "lucide-react";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { Link, matchPath, useLocation, useMatch, useNavigate, useParams } from "react-router";
import { SearchMenu } from "@/app/search-menu";
import { AreaRail, railItemClass } from "@/app/shell/area-rail";
import { SalesPanel } from "@/app/shell/sales-panel";
import { PanelEdge } from "@/components/common/panel-edge";
import { PanelItem } from "@/components/common/panel-item";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Kbd } from "@/components/ui/kbd";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar";
import { AccountMenu } from "@/features/account/parts/account-frame";
import { agentsQuery } from "@/features/agents/api/queries";
import { NewAgentDialog } from "@/features/agents/components/new-agent-dialog";
import { agentPath, agentSettingsPath, agentsPath } from "@/features/agents/model/address";
import { inboxQuery } from "@/features/inbox/api/queries";
import { InboxPanel } from "@/features/inbox/components/inbox-panel";
import { useNotifier } from "@/features/inbox/hooks/notifications";
import { IssuesPanel } from "@/features/issues/components/issues-panel";
import { PageTree } from "@/features/pages/components/page-tree";
import { AgentFace, WorkspaceMark } from "@/features/people/parts/names";
import { ProjectsPanel } from "@/features/projects/components/projects-panel";
import { routinesQuery } from "@/features/routines/api/routines";
import { needAttention, routinesPath } from "@/features/routines/model/routines";
import { pluginsPath, skillsPath } from "@/features/skills/model/address";
import type { Panel } from "@/hooks/use-panel";

interface Props {
  me: Me;
  workspace: Workspace;
}

const areas = [
  { id: "inbox", title: "Inbox", icon: Inbox, path: "inbox" },
  { id: "issues", title: "Issues", icon: CircleDot, path: "issues" },
  { id: "projects", title: "Projects", icon: Box, path: "projects" },
  { id: "sales", title: "Sales", icon: Handshake, path: "sales" },
  { id: "brain", title: "Company brain", icon: BookOpen, path: "brain" },
  { id: "agents", title: "Agents", icon: Bot, path: "agents" },
  { id: "connections", title: "Connections", icon: Plug, path: "connections" },
  { id: "settings", title: "Settings", icon: Settings, path: "settings" },
] as const;

const areaAt = (base: string, pathname: string) =>
  areas.find(({ path }) => matchPath({ path: `${base}/${path}`, end: false }, pathname)) ??
  areas[0];

/** A rail with one icon per area, and next to it what the open area holds. */
export function AppSidebar({ me, workspace, panel }: Props & { panel: Panel }) {
  const { pathname, search: params } = useLocation();
  const { setOpenMobile } = useSidebar();
  const navigate = useNavigate();
  const [isSearching, setIsSearching] = useState(false);
  const [isAdding, setIsAdding] = useState(false);
  const base = `/w/${workspace.id}`;
  const area = areaAt(base, pathname);
  const inbox = useQuery(inboxQuery(workspace.id));
  useNotifier(me.user.id, workspace, inbox.data?.waiting);
  useEffect(() => {
    setOpenMobile(false);
  }, [pathname, params, setOpenMobile]);
  const search = () => {
    setOpenMobile(false);
    setIsSearching(true);
  };
  return (
    <>
      <Sidebar variant="inset" collapsible="icon" className="group-data-[state=expanded]:pr-0">
        <div className="flex h-full min-h-0 overflow-hidden">
          <AreaRail
            header={<WorkspaceMenu me={me} workspace={workspace} />}
            links={areas.map(({ id, title, icon, path }) => ({
              to: `${base}/${path}`,
              label: title,
              icon,
              isActive: id === area.id,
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
              <h2 className="truncate text-base font-semibold tracking-tight">{area.title}</h2>
              {area.id === "agents" ? (
                <NewAgent
                  workspace={workspace}
                  onClick={() => {
                    setOpenMobile(false);
                    setIsAdding(true);
                  }}
                />
              ) : null}
            </SidebarHeader>
            {area.id === "inbox" ? <InboxPanel me={me} workspace={workspace} /> : null}
            {area.id === "issues" ? <IssuesPanel me={me} workspace={workspace} /> : null}
            {area.id === "projects" ? <ProjectsPanel me={me} workspace={workspace} /> : null}
            {area.id === "sales" ? <SalesPanel me={me} workspace={workspace} /> : null}
            {area.id === "brain" ? <BrainPanel workspace={workspace} onSearch={search} /> : null}
            {area.id === "agents" ? <AgentsPanel workspace={workspace} /> : null}
            {area.id === "connections" ? <ConnectionsPanel workspace={workspace} /> : null}
            {area.id === "settings" ? <SettingsPanel me={me} workspace={workspace} /> : null}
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

function BrainPanel({ workspace, onSearch }: { workspace: Workspace; onSearch: () => void }) {
  return (
    <>
      <SidebarContent>
        <SidebarGroup className="py-1">
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton aria-label="Search" onClick={onSearch}>
                <Search aria-hidden />
                <span className="flex-1">Search</span>
                <Kbd aria-hidden>⌘K</Kbd>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarGroup>
        <PageTree workspaceId={workspace.id} />
      </SidebarContent>
      <SidebarFooter>
        <SidebarMenu>
          <NavItem
            to={`/w/${workspace.id}/brain/trash`}
            icon={<Trash2 aria-hidden />}
            label="Trash"
          />
        </SidebarMenu>
      </SidebarFooter>
    </>
  );
}

/** Not while there are none. The middle offers it then. */
function NewAgent({ workspace, onClick }: { workspace: Workspace; onClick: () => void }) {
  const { data: agents = [] } = useQuery(agentsQuery(workspace.id));
  return agents.some(({ canUse }) => canUse) ? (
    <Button variant="outline" size="sm" onClick={onClick}>
      <Plus aria-hidden data-icon="inline-start" />
      New agent
    </Button>
  ) : null;
}

/** Every agent, whatever is open. Those that this person can only change lead to their settings. */
function AgentsPanel({ workspace }: { workspace: Workspace }) {
  const { agentId } = useParams();
  const { pathname } = useLocation();
  const { data: agents = [] } = useQuery({ ...agentsQuery(workspace.id), refetchInterval: 5000 });
  const { data: routines = [] } = useQuery(routinesQuery(workspace.id));
  const troubled = needAttention(routines).length;
  const isInRoutines = matchPath(`${routinesPath(workspace.id)}/*`, pathname) !== null;
  const usable = agents.filter(({ canUse }) => canUse);
  const others = agents.filter(({ canUse }) => !canUse);
  return (
    <SidebarContent>
      <SidebarGroup className="py-1">
        <SidebarMenu>
          <NavItem
            to={agentsPath(workspace.id)}
            isActive={agentId === undefined && !isInRoutines}
            icon={<Bot aria-hidden />}
            label="All agents"
          />
          <PanelItem
            to={routinesPath(workspace.id)}
            isActive={isInRoutines}
            icon={Clock}
            label="Routines"
            count={troubled > 0 ? troubled : undefined}
          />
        </SidebarMenu>
      </SidebarGroup>
      {usable.length > 0 ? (
        <SidebarGroup className="py-1">
          <SidebarGroupLabel>Your agents</SidebarGroupLabel>
          <SidebarMenu ref={showCurrent}>
            {usable.map(({ id, name, face, isNewer }) => (
              <NavItem
                key={id}
                to={agentPath(workspace.id, id)}
                icon={<AgentFace face={face} />}
                label={name}
                note={isNewer ? "New version" : undefined}
              />
            ))}
          </SidebarMenu>
        </SidebarGroup>
      ) : null}
      {others.length > 0 ? (
        <SidebarGroup className="py-1">
          <SidebarGroupLabel>Agents you can only change</SidebarGroupLabel>
          <SidebarMenu>
            {others.map(({ id, name, face }) => (
              <NavItem
                key={id}
                to={agentSettingsPath(workspace.id, id)}
                icon={<AgentFace face={face} />}
                label={name}
              />
            ))}
          </SidebarMenu>
          <p className="px-2 pt-1 text-xs text-muted-foreground">
            They are private and not shared with you, or read with a role you are not in.
          </p>
        </SidebarGroup>
      ) : null}
    </SidebarContent>
  );
}

const showCurrent = (list: HTMLElement | null) =>
  list?.querySelector("[aria-current=page]")?.scrollIntoView({ block: "nearest" });

function ConnectionsPanel({ workspace }: { workspace: Workspace }) {
  return (
    <SidebarContent>
      <SidebarGroup className="py-1">
        <SidebarMenu>
          <NavItem to={skillsPath(workspace.id)} icon={<Blocks aria-hidden />} label="Skills" />
          <NavItem
            to={`/w/${workspace.id}/connections/mcp-servers`}
            icon={<Server aria-hidden />}
            label="MCP servers"
          />
          <NavItem to={pluginsPath(workspace.id)} icon={<Package aria-hidden />} label="Plugins" />
        </SidebarMenu>
      </SidebarGroup>
    </SidebarContent>
  );
}

function SettingsPanel({ me, workspace }: Props) {
  const base = `/w/${workspace.id}/settings`;
  return (
    <SidebarContent>
      <NavGroup label="Workspace">
        <NavItem to={base} end icon={<SlidersHorizontal aria-hidden />} label="General" />
        <NavItem to={`${base}/members`} icon={<Users aria-hidden />} label="Teammates" />
        <NavItem to={`${base}/roles`} icon={<Tag aria-hidden />} label="Roles" />
        {can(workspace.role, "models.manage") ? (
          <NavItem to={`${base}/models`} icon={<Cpu aria-hidden />} label="Models" />
        ) : null}
        {can(workspace.role, "spending.read") ? (
          <NavItem to={`${base}/spending`} icon={<ChartColumn aria-hidden />} label="Spending" />
        ) : null}
        <NavItem to={`${base}/sales`} icon={<Handshake aria-hidden />} label="Sales" />
      </NavGroup>
      {me.installation ? (
        <NavGroup label="Server">
          <NavItem to={`${base}/installation`} icon={<Server aria-hidden />} label="Installation" />
        </NavGroup>
      ) : null}
    </SidebarContent>
  );
}

function NavGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <SidebarGroup className="py-1">
      <SidebarGroupLabel>{label}</SidebarGroupLabel>
      <SidebarGroupContent>
        <SidebarMenu>{children}</SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  );
}

function NavItem({
  to,
  end = false,
  isActive: isHere,
  icon,
  label,
  note,
}: {
  to: string;
  /** Says so itself for more than one address. */
  isActive?: boolean;
  /** Whether only this very address counts, and not those below it. */
  end?: boolean;
  icon: ReactNode;
  label: string;
  /** Marks it with a dot, and says this to a screen reader. */
  note?: string | undefined;
}) {
  const isMatch = useMatch({ path: to, end }) !== null;
  const isActive = isHere ?? isMatch;
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        isActive={isActive}
        render={<Link to={to} aria-current={isActive ? "page" : undefined} />}
      >
        {icon}
        <span>{label}</span>
        {note ? (
          <span
            role="img"
            aria-label={note}
            title={note}
            className="ml-auto size-2 shrink-0 rounded-full bg-primary"
          />
        ) : null}
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}

function WorkspaceMenu({ me, workspace }: Props) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`${workspace.name}, menu`}
        title={workspace.name}
        render={<button type="button" className={railItemClass} />}
      >
        <WorkspaceMark name={workspace.name} />
      </DropdownMenuTrigger>
      <DropdownMenuContent side="right" align="start" className="min-w-56">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Workspaces</DropdownMenuLabel>
          {me.workspaces.map(({ id, name }) => (
            <DropdownMenuItem key={id} render={<Link to={`/w/${id}/inbox`} />}>
              <WorkspaceMark name={name} />
              <span className="min-w-0 flex-1 truncate">{name}</span>
              {id === workspace.id ? <Check aria-label="Current" /> : null}
            </DropdownMenuItem>
          ))}
          <DropdownMenuItem render={<Link to="/workspaces/new" />}>
            <Plus />
            Create workspace
          </DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          {can(workspace.role, "people.manage") ? (
            <DropdownMenuItem
              render={<Link to={`/w/${workspace.id}/settings/members?invite=true`} />}
            >
              <UserPlus />
              Invite people
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuItem render={<Link to={`/w/${workspace.id}/settings`} />}>
            <Settings />
            Settings
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
