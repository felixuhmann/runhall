import { ChevronRight } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Marker, MarkerContent } from "@/components/ui/marker";

/** One quiet line that opens what is below it. One can hold another. */
export function Disclosure({
  label,
  children,
  ...props
}: { label: ReactNode; children: ReactNode } & Pick<
  ComponentProps<typeof Collapsible>,
  "open" | "onOpenChange"
>) {
  return (
    <Collapsible {...props}>
      <CollapsibleTrigger
        className="group/trigger"
        render={<Marker render={<button type="button" />} />}
      >
        <MarkerContent>{label}</MarkerContent>
        <ChevronRight
          aria-hidden
          className="shrink-0 transition-transform group-data-panel-open/trigger:rotate-90"
        />
      </CollapsibleTrigger>
      <CollapsibleContent>{children}</CollapsibleContent>
    </Collapsible>
  );
}
