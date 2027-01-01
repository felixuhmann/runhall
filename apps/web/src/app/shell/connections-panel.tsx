import type { Workspace } from "@company/shared";
import { Blocks, Package, Server } from "lucide-react";
import { NavItem, PanelGroup } from "@/components/common/panel-nav";
import { SidebarContent } from "@/components/ui/sidebar";
import { pluginsPath, skillsPath } from "@/features/skills/model/address";

export function ConnectionsPanel({ workspace }: { workspace: Workspace }) {
  return (
    <SidebarContent>
      <PanelGroup>
        <NavItem to={skillsPath(workspace.id)} icon={<Blocks aria-hidden />} label="Skills" />
        <NavItem
          to={`/w/${workspace.id}/connections/mcp-servers`}
          icon={<Server aria-hidden />}
          label="MCP servers"
        />
        <NavItem to={pluginsPath(workspace.id)} icon={<Package aria-hidden />} label="Plugins" />
      </PanelGroup>
    </SidebarContent>
  );
}
