import { ChevronRight } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";

export const link = "font-medium text-foreground underline underline-offset-4";
/** The line that opens it. */
export const OpensLine = ({ children }: { children: ReactNode }) => (
  <CollapsibleTrigger className="group/line flex w-fit max-w-full items-center gap-2 rounded-sm text-left outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50">
    {children}
    <ChevronRight
      aria-hidden
      className="size-3.5 shrink-0 transition-transform group-data-panel-open/line:rotate-90"
    />
  </CollapsibleTrigger>
);

export function Opens({
  icon: Icon,
  label,
  isOpen = false,
  action,
  children,
}: {
  icon: LucideIcon;
  label: string;
  /** Stands beside the line. */
  action?: ReactNode;
  /** Only at first. */
  isOpen?: boolean;
  children: ReactNode;
}) {
  return (
    <Collapsible defaultOpen={isOpen}>
      <div className="flex items-center gap-2">
        <OpensLine>
          <Icon aria-hidden className="size-4 shrink-0" />
          <span className="min-w-0 truncate">{label}</span>
        </OpensLine>
        {action}
      </div>
      <CollapsibleContent className="mt-2 max-h-96 overflow-y-auto rounded-lg border bg-muted/40 px-4 py-3">
        {children}
      </CollapsibleContent>
    </Collapsible>
  );
}

export const PlainLine = ({ icon: Icon, label }: { icon: LucideIcon; label: string }) => (
  <p className="flex items-center gap-2">
    <Icon aria-hidden className="size-4 shrink-0" />
    <span className="min-w-0 wrap-anywhere">{label}</span>
  </p>
);

export const OpenLink = ({ to, children }: { to: string; children: ReactNode }) => (
  <p className="mb-3">
    <Link to={to} className={link}>
      {children}
    </Link>
  </p>
);
