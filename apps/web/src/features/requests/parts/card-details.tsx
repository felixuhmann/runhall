import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";

/** A decided card keeps what it was about, behind a line that opens. */
export function Shown({
  isOpen,
  isExpanded,
  setIsExpanded,
  children,
}: {
  isOpen: boolean;
  isExpanded: boolean;
  setIsExpanded: (isExpanded: boolean) => void;
  children: ReactNode;
}) {
  if (isOpen) {
    return <div>{children}</div>;
  }
  return (
    <Collapsible open={isExpanded} onOpenChange={setIsExpanded}>
      <CollapsibleTrigger className="group/line flex items-center gap-2 rounded-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50">
        Details
        <ChevronRight
          aria-hidden
          className="size-3.5 transition-transform group-data-panel-open/line:rotate-90"
        />
      </CollapsibleTrigger>
      <CollapsibleContent className="mt-3">{children}</CollapsibleContent>
    </Collapsible>
  );
}
