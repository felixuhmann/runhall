import type { LucideIcon } from "lucide-react";
import type { ReactElement, ReactNode } from "react";
import { Link } from "react-router";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

export interface RailEntry {
  to: string;
  label: string;
  icon: LucideIcon;
  isActive: boolean;
}

const itemClass =
  "flex size-10 items-center justify-center rounded-lg text-sidebar-foreground/70 ring-sidebar-ring outline-hidden transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 data-active:bg-sidebar-accent data-active:text-sidebar-foreground [&_svg]:size-5";

/** One icon per area. Its name shows next to it on hover and is what a screen reader says. */
export function AreaRail({
  top,
  bottom,
  header,
  footer,
}: {
  top: Array<RailEntry>;
  bottom: Array<RailEntry>;
  header: ReactNode;
  footer: ReactNode;
}) {
  return (
    <nav aria-label="Areas" className="flex h-full w-14 shrink-0 flex-col items-center gap-1 py-2">
      <div className="mb-2">{header}</div>
      {top.map((entry) => (
        <RailLink key={entry.to} entry={entry} />
      ))}
      <div className="mt-auto" />
      {bottom.map((entry) => (
        <RailLink key={entry.to} entry={entry} />
      ))}
      {footer}
    </nav>
  );
}

function RailLink({ entry: { to, label, icon: Icon, isActive } }: { entry: RailEntry }) {
  return (
    <RailTip label={label}>
      <Link
        to={to}
        aria-label={label}
        aria-current={isActive ? "page" : undefined}
        data-active={isActive || undefined}
        className={itemClass}
      >
        <Icon aria-hidden />
      </Link>
    </RailTip>
  );
}

export function RailTip({ label, children }: { label: string; children: ReactElement }) {
  return (
    <Tooltip>
      <TooltipTrigger render={children} />
      <TooltipContent side="right">{label}</TooltipContent>
    </Tooltip>
  );
}

/** For what opens a menu from the rail. */
export const railButtonClass = itemClass;
