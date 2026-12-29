import type { LucideIcon } from "lucide-react";
import { Link } from "react-router";
import { SidebarMenuBadge, SidebarMenuButton, SidebarMenuItem } from "@/components/ui/sidebar";

/** A list of an area, and how much is in it. It stays marked while something from it is open. */
export function PanelItem({
  label,
  to,
  icon: Icon,
  isActive,
  count,
}: {
  label: string;
  to: string;
  icon: LucideIcon;
  isActive: boolean;
  count?: number | undefined;
}) {
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        isActive={isActive}
        className="pr-10"
        title={label}
        render={<Link to={to} aria-current={isActive ? "page" : undefined} />}
      >
        <Icon aria-hidden />
        <span>{label}</span>
      </SidebarMenuButton>
      {count === undefined ? null : <SidebarMenuBadge>{count}</SidebarMenuBadge>}
    </SidebarMenuItem>
  );
}
