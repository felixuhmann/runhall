import { can } from "@company/shared";
import type { Me, Workspace } from "@company/shared";
import {
  BookOpen,
  Check,
  Cpu,
  Inbox,
  MessagesSquare,
  Plus,
  Search,
  Server,
  Settings,
  SlidersHorizontal,
  Sparkles,
  SquarePen,
  Trash2,
  UserPlus,
  Users,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { Link, matchPath, useLocation, useMatch } from "react-router";
import { AccountMenu } from "@/components/account-frame";
import { WorkspaceMark } from "@/components/names";
import { SearchMenu } from "@/components/search-menu";
import { AreaRail, railButtonClass } from "@/components/shell/area-rail";
import { ConversationList } from "@/components/shell/conversation-list";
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
import { askPath } from "@/lib/ask";

interface Props {
  me: Me;
  workspace: Workspace;
}

type Area = "inbox" | "brain" | "ask" | "settings";

const areaTitle = {
  inbox: "Inbox",
  brain: "Company brain",
  ask: "Ask",
  settings: "Settings",
} satisfies Record<Area, string>;

function areaOf(pathname: string): Area {
  const isAt = (path: string) => matchPath({ path, end: false }, pathname) !== null;
  if (isAt("/w/:workspaceId/brain/ask")) {
    return "ask";
  }
  if (isAt("/w/:workspaceId/brain")) {
    return "brain";
  }
  return isAt("/w/:workspaceId/settings") ? "settings" : "inbox";
}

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
  const area = areaOf(pathname);
  const base = `/w/${workspace.id}`;
  const members = `${base}/settings/members`;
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
            top={[
              { to: `${base}/inbox`, label: "Inbox", icon: Inbox, isActive: area === "inbox" },
              {
                to: `${base}/brain`,
                label: "Company brain",
                icon: BookOpen,
                isActive: area === "brain",
              },
              {
                to: askPath(workspace.id),
                label: "Ask",
                icon: MessagesSquare,
                isActive: area === "ask",
              },
            ]}
            bottom={[
              ...(workspace.kind === "team"
                ? [{ to: members, label: "Teammates", icon: Users, isActive: pathname === members }]
                : []),
              {
                to: `${base}/settings`,
                label: "Settings",
                icon: Settings,
                isActive: area === "settings" && pathname !== members,
              },
            ]}
            footer={
              <AccountMenu
                me={me}
                trigger={<button type="button" className={railButtonClass} />}
                isCompact
              />
            }
          />
          <div className="flex min-w-0 flex-1 flex-col border-l border-sidebar-border bg-background group-data-[collapsible=icon]:hidden md:w-[calc(var(--sidebar-width)-4rem)] md:flex-none md:rounded-l-xl md:border">
            <SidebarHeader className="h-14 flex-row items-center px-4 py-0">
              <h2 className="truncate text-base font-semibold tracking-tight">{areaTitle[area]}</h2>
            </SidebarHeader>
            {area === "inbox" ? (
              <p className="px-4 text-sm text-muted-foreground">Nothing new.</p>
            ) : null}
            {area === "brain" ? <BrainPanel workspace={workspace} onSearch={search} /> : null}
            {area === "ask" ? <AskPanel workspace={workspace} /> : null}
            {area === "settings" ? <SettingsPanel me={me} workspace={workspace} /> : null}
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
            <NavItem to={askPath(workspace.id)} icon={Sparkles} label="Ask the brain" />
            <SidebarMenuItem>
              <SidebarMenuButton aria-label="Search" onClick={onSearch}>
                <Search aria-hidden />
                <span className="flex-1">Search pages</span>
                <Kbd aria-hidden>⌘K</Kbd>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarGroup>
        <PageTree workspaceId={workspace.id} />
      </SidebarContent>
      <SidebarFooter>
        <SidebarMenu>
          <NavItem to={`/w/${workspace.id}/brain/trash`} icon={Trash2} label="Trash" />
        </SidebarMenu>
      </SidebarFooter>
    </>
  );
}

function AskPanel({ workspace }: { workspace: Workspace }) {
  return (
    <SidebarContent>
      <SidebarGroup className="py-1">
        <SidebarMenu>
          <NavItem to={askPath(workspace.id)} end icon={SquarePen} label="New question" />
        </SidebarMenu>
      </SidebarGroup>
      <ConversationList workspaceId={workspace.id} />
    </SidebarContent>
  );
}

function SettingsPanel({ me, workspace }: Props) {
  const base = `/w/${workspace.id}/settings`;
  return (
    <SidebarContent>
      <NavGroup label="Workspace">
        <NavItem to={base} end icon={SlidersHorizontal} label="General" />
        {workspace.kind === "team" ? (
          <NavItem to={`${base}/members`} icon={Users} label="Teammates" />
        ) : null}
        {can(workspace, "models.manage") ? (
          <NavItem to={`${base}/models`} icon={Cpu} label="Models" />
        ) : null}
      </NavGroup>
      {me.installation ? (
        <NavGroup label="Server">
          <NavItem to={`${base}/installation`} icon={Server} label="Installation" />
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
  icon: Icon,
  label,
}: {
  to: string;
  /** Whether only this very address counts, and not those below it. */
  end?: boolean;
  icon: LucideIcon;
  label: string;
}) {
  const isActive = useMatch({ path: to, end }) !== null;
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        isActive={isActive}
        render={<Link to={to} aria-current={isActive ? "page" : undefined} />}
      >
        <Icon aria-hidden />
        <span>{label}</span>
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
        className={railButtonClass}
      >
        <WorkspaceMark name={workspace.name} kind={workspace.kind} />
      </DropdownMenuTrigger>
      <DropdownMenuContent side="right" align="start" className="min-w-56">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Workspaces</DropdownMenuLabel>
          {me.workspaces.map(({ id, name, kind }) => (
            <DropdownMenuItem key={id} render={<Link to={`/w/${id}/inbox`} />}>
              <WorkspaceMark name={name} kind={kind} />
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
          {can(workspace, "people.manage") ? (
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
