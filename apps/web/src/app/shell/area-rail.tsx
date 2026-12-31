import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { Badge } from "@/components/ui/badge";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

/** For everything in the rail, also what opens a menu. */
export const railItemClass =
  "flex size-10 items-center justify-center rounded-lg text-sidebar-foreground/70 ring-sidebar-ring outline-hidden transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 data-active:bg-sidebar-accent data-active:text-sidebar-foreground [&_svg]:size-5";

/**
 * One icon per area, the last one at the bottom. Its name shows next to it on hover and is what a
 * screen reader says.
 */
export function AreaRail({
  links,
  header,
  footer,
}: {
  links: Array<{
    to: string;
    label: string;
    icon: LucideIcon;
    isActive: boolean;
    /** How many things there wait for this person. */
    waiting: number;
  }>;
  header: ReactNode;
  footer: ReactNode;
}) {
  return (
    <nav aria-label="Areas" className="flex h-full w-14 shrink-0 flex-col items-center gap-1 py-2">
      <div className="mb-2">{header}</div>
      {links.map(({ to, label, icon: Icon, isActive, waiting }) => (
        <Tooltip key={to}>
          <TooltipTrigger
            render={
              <Link
                to={to}
                aria-label={waiting > 0 ? `${label}, ${waiting} waiting` : label}
                aria-current={isActive ? "page" : undefined}
                data-active={isActive || undefined}
                className={`${railItemClass} relative last-of-type:mt-auto`}
              />
            }
          >
            <Icon aria-hidden />
            {waiting > 0 ? (
              <Badge aria-hidden className="absolute top-0 right-0 h-4 min-w-4 px-1 tabular-nums">
                {waiting > 99 ? "99+" : waiting}
              </Badge>
            ) : null}
          </TooltipTrigger>
          <TooltipContent side="right">{label}</TooltipContent>
        </Tooltip>
      ))}
      {footer}
    </nav>
  );
}
