import { cn } from "cn";
import type { ComponentProps, ReactNode } from "react";
import { Link, useMatch } from "react-router";
import {
  SidebarGroup,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar";

/** A list in the panel of an area. What else is given goes to the list itself. */
export const PanelGroup = ({
  title,
  below,
  ...list
}: Omit<ComponentProps<typeof SidebarMenu>, "title"> & {
  title?: string;
  /** Stands below the list. */
  below?: ReactNode;
}) => (
  <SidebarGroup className="py-1">
    {title === undefined ? null : <SidebarGroupLabel>{title}</SidebarGroupLabel>}
    <SidebarMenu {...list} />
    {below}
  </SidebarGroup>
);

/** Leads to a part of an area. It stays marked while something from it is open. */
export function NavItem({
  to,
  end = false,
  isActive: isHere,
  icon,
  label,
  count,
  note,
}: {
  to: string;
  /** Whether only this very address counts, and not those below it. */
  end?: boolean;
  /** Says so itself for more than one address. */
  isActive?: boolean;
  icon: ReactNode;
  label: string;
  /** How much is in it. */
  count?: number | undefined;
  /** Marks it with a dot, and says this to a screen reader. */
  note?: string | undefined;
}) {
  const isMatch = useMatch({ path: to, end }) !== null;
  const isActive = isHere ?? isMatch;
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        isActive={isActive}
        className={cn(count !== undefined && "pr-10")}
        title={label}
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
      {count === undefined ? null : <SidebarMenuBadge>{count}</SidebarMenuBadge>}
    </SidebarMenuItem>
  );
}
