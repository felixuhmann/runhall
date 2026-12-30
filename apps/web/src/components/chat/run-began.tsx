import { MessagePrimitive } from "@assistant-ui/react";
import { ChevronRight, Clock } from "lucide-react";
import type { Ref } from "react";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { formatDay } from "@/lib/messages";
import type { RunBegan as Began } from "@/lib/routines";

/** Stands where a question would. It keeps the instruction, also after the routine changed. */
export function RunBegan({
  began: { text, at, startedBy, lateAt },
  ref,
}: {
  began: Began;
  ref: Ref<HTMLDivElement> | undefined;
}) {
  return (
    <MessagePrimitive.Root ref={ref} className="scroll-mt-6 text-sm text-muted-foreground">
      <Collapsible>
        <CollapsibleTrigger className="group/line flex items-center gap-2 rounded-sm text-left outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50">
          <Clock aria-hidden className="size-4 shrink-0" />
          {startedBy === "hand"
            ? "Started by hand"
            : lateAt
              ? `Started late, on ${formatDay(lateAt)}, for ${formatDay(at)}`
              : "Started by itself"}
          <ChevronRight
            aria-hidden
            className="size-3.5 shrink-0 transition-transform group-data-panel-open/line:rotate-90"
          />
        </CollapsibleTrigger>
        <CollapsibleContent className="mt-2 rounded-lg border bg-muted/40 px-4 py-3 whitespace-pre-wrap wrap-anywhere">
          {text}
        </CollapsibleContent>
      </Collapsible>
    </MessagePrimitive.Root>
  );
}
