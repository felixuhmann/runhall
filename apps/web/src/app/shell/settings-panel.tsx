import { can } from "@company/shared";
import type { Me, Workspace } from "@company/shared";
import { ChartColumn, Cpu, Handshake, Server, SlidersHorizontal, Tag, Users } from "lucide-react";
import { NavItem, PanelGroup } from "@/components/common/panel-nav";
import { SidebarContent } from "@/components/ui/sidebar";

export function SettingsPanel({ me, workspace }: { me: Me; workspace: Workspace }) {
  const base = `/w/${workspace.id}/settings`;
  return (
    <SidebarContent>
      <PanelGroup title="Workspace">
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
      </PanelGroup>
      {me.installation ? (
        <PanelGroup title="Server">
          <NavItem to={`${base}/installation`} icon={<Server aria-hidden />} label="Installation" />
        </PanelGroup>
      ) : null}
    </SidebarContent>
  );
}
