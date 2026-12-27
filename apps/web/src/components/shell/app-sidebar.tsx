import { can } from "@company/shared";
import type { Me, Workspace } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import {
  Blocks,
  BookOpen,
  Bot,
  Check,
  Cpu,
  Inbox,
  MessagesSquare,
  Plug,
  Plus,
  Search,
  Server,
  Settings,
  SlidersHorizontal,
  Sparkles,
  SquarePen,
  Tag,
  Trash2,
  UserPlus,
  Users,
} from "lucide-react";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { Link, matchPath, useLocation, useMatch } from "react-router";
import { AccountMenu } from "@/components/account-frame";
import { AgentFace, WorkspaceMark } from "@/components/names";
import { SearchMenu } from "@/components/search-menu";
import { AreaRail, railItemClass } from "@/components/shell/area-rail";
import { ConversationList } from "@/components/shell/conversation-list";
import { InboxPanel } from "@/components/shell/inbox-panel";
import { PageTree } from "@/components/shell/page-tree";
import { ResizeRail } from "@/components/shell/resize-rail";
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
import { agentPath, agentsPath } from "@/lib/agents";
import { askPath } from "@/lib/ask";
import { useNotifier } from "@/lib/notifications";
import { agentsQuery, inboxQuery } from "@/lib/queries";
import { skillsPath } from "@/lib/skills";

interface Props {
  me: Me;
  workspace: Workspace;
}

const areas = [
  { id: "inbox", title: "Inbox", icon: Inbox, path: "inbox" },
  { id: "brain", title: "Company brain", icon: BookOpen, path: "brain" },
  { id: "agents", title: "Agents", icon: Bot, path: "agents" },
  { id: "ask", title: "Ask", icon: MessagesSquare, path: "brain/ask" },
  { id: "connections", title: "Connections", icon: Plug, path: "connections" },
  { id: "settings", title: "Settings", icon: Settings, path: "settings" },
] as const;

/** The last match counts, because Ask has its address below the brain. */
const areaAt = (base: string, pathname: string) =>
  areas.findLast(({ path }) => matchPath({ path: `${base}/${path}`, end: false }, pathname)) ??
  areas[0];

/** A rail with one icon per area, and next to it what the open area holds. */
export function AppSidebar({
  me,
  workspace,
  width,
  onWidthChange,
}: Props & { width: number; onWidthChange: (width: number) => void }) {
  const { pathname } = useLocation();
  const { setOpenMobile } = useSidebar();
  const [isSearching, setIsSearching] = useState(false);
  const base = `/w/${workspace.id}`;
  const area = areaAt(base, pathname);
  const inbox = useQuery(inboxQuery(workspace.id));
  useNotifier(me.user.id, workspace, inbox.data?.waiting);
  useEffect(() => {
    setOpenMobile(false);
  }, [pathname, setOpenMobile]);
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
                isCompact
              />
            }
          />
          <div className="flex min-w-0 flex-1 flex-col border-l border-sidebar-border bg-background group-data-[collapsible=icon]:hidden md:w-[calc(var(--sidebar-width)-4rem)] md:flex-none md:rounded-l-xl md:border">
            <SidebarHeader className="h-14 flex-row items-center px-4 py-0">
              <h2 className="truncate text-base font-semibold tracking-tight">{area.title}</h2>
            </SidebarHeader>
            {area.id === "inbox" ? <InboxPanel me={me} workspace={workspace} /> : null}
            {area.id === "brain" ? <BrainPanel workspace={workspace} onSearch={search} /> : null}
            {area.id === "ask" ? <AskPanel me={me} workspace={workspace} /> : null}
            {area.id === "agents" ? <AgentsPanel me={me} workspace={workspace} /> : null}
            {area.id === "connections" ? <ConnectionsPanel workspace={workspace} /> : null}
            {area.id === "settings" ? <SettingsPanel me={me} workspace={workspace} /> : null}
          </div>
        </div>
        <ResizeRail width={width} onWidthChange={onWidthChange} />
      </Sidebar>
      {/* Outside, because on a phone the sidebar goes away when it closes. */}
      <SearchMenu workspaceId={workspace.id} isOpen={isSearching} onOpenChange={setIsSearching} />
    </>
  );
}

function BrainPanel({ workspace, onSearch }: { workspace: Workspace; onSearch: () => void }) {
  return (
    <>
      <SidebarContent>
        <SidebarGroup className="py-1">
          <SidebarMenu>
            <NavItem
              to={askPath(workspace.id)}
              icon={<Sparkles aria-hidden />}
              label="Ask the brain"
            />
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

function AskPanel({ me, workspace }: Props) {
  return (
    <SidebarContent>
      <SidebarGroup className="py-1">
        <SidebarMenu>
          <NavItem
            to={askPath(workspace.id)}
            end
            icon={<SquarePen aria-hidden />}
            label="New question"
          />
        </SidebarMenu>
      </SidebarGroup>
      <ConversationList workspaceId={workspace.id} userId={me.user.id} agentId={null} />
    </SidebarContent>
  );
}

/** The overview lists the agents itself. While one is open, the panel leads to the others. */
function AgentsPanel({ me, workspace }: Props) {
  const agents = useQuery(agentsQuery(workspace.id));
  const usable = agents.data?.filter(({ canUse }) => canUse) ?? [];
  const agentId = useMatch("/w/:workspaceId/agents/:agentId/*")?.params.agentId;
  const open = usable.find(({ id }) => id === agentId);
  const isUsable = agentId !== undefined && open !== undefined;
  return (
    <SidebarContent>
      <SidebarGroup className="py-1">
        <SidebarMenu>
          <NavItem
            to={agentsPath(workspace.id)}
            end
            icon={<Bot aria-hidden />}
            label="All agents"
          />
        </SidebarMenu>
      </SidebarGroup>
      {agentId !== undefined && usable.length > 0 ? (
        <SidebarGroup className="py-1">
          <SidebarGroupLabel>Your agents</SidebarGroupLabel>
          {/* Many agents scroll here, so that the threads below stay in reach. */}
          <SidebarMenu ref={showCurrent} className="max-h-68 overflow-y-auto">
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
      {isUsable ? (
        <>
          <SidebarGroup className="py-1">
            <SidebarMenu>
              <NavItem
                to={agentPath(workspace.id, agentId)}
                end
                icon={<SquarePen aria-hidden />}
                label="New message"
              />
            </SidebarMenu>
          </SidebarGroup>
          <ConversationList
            key={agentId}
            workspaceId={workspace.id}
            userId={me.user.id}
            agentId={agentId}
            isPublic={open.access.kind === "public"}
          />
        </>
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
            to={`/w/${workspace.id}/connections/servers`}
            icon={<Server aria-hidden />}
            label="Tool servers"
          />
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
  icon,
  label,
  note,
}: {
  to: string;
  /** Whether only this very address counts, and not those below it. */
  end?: boolean;
  icon: ReactNode;
  label: string;
  /** Marks it with a dot, and says this to a screen reader. */
  note?: string | undefined;
}) {
  const isActive = useMatch({ path: to, end }) !== null;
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
        className={railItemClass}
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
