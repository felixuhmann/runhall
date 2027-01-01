import type { Workspace } from "@company/shared";
import { Search, Trash2 } from "lucide-react";
import { NavItem, PanelGroup } from "@/components/common/panel-nav";
import { Kbd } from "@/components/ui/kbd";
import {
  SidebarContent,
  SidebarFooter,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar";
import { PageTree } from "@/features/pages/components/page-tree";

export function BrainPanel({
  workspace,
  onSearch,
}: {
  workspace: Workspace;
  onSearch: () => void;
}) {
  return (
    <>
      <SidebarContent>
        <PanelGroup>
          <SidebarMenuItem>
            <SidebarMenuButton aria-label="Search" onClick={onSearch}>
              <Search aria-hidden />
              <span className="flex-1">Search</span>
              <Kbd aria-hidden>⌘K</Kbd>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </PanelGroup>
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
