import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router";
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
  links: Array<{ to: string; label: string; icon: LucideIcon; isActive: boolean }>;
  header: ReactNode;
  footer: ReactNode;
}) {
  return (
    <nav aria-label="Areas" className="flex h-full w-14 shrink-0 flex-col items-center gap-1 py-2">
      <div className="mb-2">{header}</div>
      {links.map(({ to, label, icon: Icon, isActive }) => (
        <Tooltip key={to}>
          <TooltipTrigger
            render={
              <Link
                to={to}
                aria-label={label}
                aria-current={isActive ? "page" : undefined}
                data-active={isActive || undefined}
                className={`${railItemClass} last-of-type:mt-auto`}
              />
            }
          >
            <Icon aria-hidden />
          </TooltipTrigger>
          <TooltipContent side="right">{label}</TooltipContent>
        </Tooltip>
      ))}
      {footer}
    </nav>
  );
}
