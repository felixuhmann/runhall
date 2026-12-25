import { can } from "@company/shared";
import type { Me, Workspace } from "@company/shared";
import {
  Check,
  ChevronLeft,
  ChevronsUpDown,
  Cpu,
  Inbox,
  MessageCircleQuestion,
  Plus,
  Server,
  Settings,
  SlidersHorizontal,
  Trash2,
  UserPlus,
  Users,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useEffect } from "react";
import type { ReactNode } from "react";
import { Link, useLocation, useMatch } from "react-router";
import { AccountMenu } from "@/components/account-frame";
import { WorkspaceMark } from "@/components/names";
import { PageTree } from "@/components/page-tree";
import { SearchMenu } from "@/components/search-menu";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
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

/** The one place to navigate. Settings replaces its content until the person goes back. */
export function AppSidebar({ me, workspace }: Props) {
  const { pathname } = useLocation();
  const { setOpenMobile } = useSidebar();
  const isInSettings = useMatch("/w/:workspaceId/settings/*") !== null;
  useEffect(() => {
    setOpenMobile(false);
  }, [pathname, setOpenMobile]);
  return (
    <Sidebar variant="inset">
      {isInSettings ? (
        <SettingsNav me={me} workspace={workspace} />
      ) : (
        <WorkspaceNav me={me} workspace={workspace} />
      )}
      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem>
            <AccountMenu me={me} trigger={<SidebarMenuButton />} />
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  );
}

function WorkspaceNav({ me, workspace }: Props) {
  const base = `/w/${workspace.id}`;
  return (
    <>
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <WorkspaceMenu me={me} workspace={workspace} />
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarMenu>
            <SearchMenu workspaceId={workspace.id} />
            <NavItem to={`${base}/inbox`} icon={Inbox} label="Inbox" />
            <NavItem to={askPath(workspace.id)} icon={MessageCircleQuestion} label="Ask" />
          </SidebarMenu>
        </SidebarGroup>
        <PageTree workspaceId={workspace.id} />
        <SidebarGroup className="mt-auto">
          <SidebarMenu>
            <NavItem to={`${base}/brain/trash`} icon={Trash2} label="Trash" />
            <NavItem to={`${base}/settings`} icon={Settings} label="Settings" />
          </SidebarMenu>
        </SidebarGroup>
      </SidebarContent>
    </>
  );
}

function SettingsNav({ me, workspace }: Props) {
  const base = `/w/${workspace.id}/settings`;
  return (
    <>
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton render={<Link to={`/w/${workspace.id}/inbox`} />}>
              <ChevronLeft aria-hidden />
              <span>Back to app</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <NavGroup label="Workspace">
          <NavItem to={base} end icon={SlidersHorizontal} label="General" />
          {workspace.kind === "team" ? (
            <NavItem to={`${base}/members`} icon={Users} label="Members" />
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
    </>
  );
}

function NavGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <SidebarGroup>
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
      <DropdownMenuTrigger render={<SidebarMenuButton aria-label={`${workspace.name}, menu`} />}>
        <WorkspaceMark name={workspace.name} kind={workspace.kind} />
        <span className="min-w-0 flex-1 truncate font-medium">{workspace.name}</span>
        <ChevronsUpDown aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent className="min-w-56">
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
