import { MessagePrimitive } from "@assistant-ui/react";
import { ChevronRight, Clock, Eye, Zap } from "lucide-react";
import type { Ref } from "react";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { howItBegan } from "@/features/chat/model/thread-text";
import type { RunBegan as Began } from "@/features/routines/model/routines";

/** Stands where a question would. It keeps the instruction, also after the routine changed. */
export function RunBegan({ began, ref }: { began: Began; ref: Ref<HTMLDivElement> | undefined }) {
  const other = began.news ? Eye : Clock;
  const Icon = began.happened ? Zap : other;
  return (
    <MessagePrimitive.Root ref={ref} className="scroll-mt-6 text-sm text-muted-foreground">
      <Collapsible>
        <CollapsibleTrigger className="group/line flex items-center gap-2 rounded-sm text-left outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50">
          <Icon aria-hidden className="size-4 shrink-0" />
          <span className="min-w-0 wrap-anywhere">{howItBegan(began)}</span>
          <ChevronRight
            aria-hidden
            className="size-3.5 shrink-0 transition-transform group-data-panel-open/line:rotate-90"
          />
        </CollapsibleTrigger>
        <CollapsibleContent className="mt-2 rounded-lg border bg-muted/40 px-4 py-3 wrap-anywhere whitespace-pre-wrap">
          {began.text}
        </CollapsibleContent>
      </Collapsible>
    </MessagePrimitive.Root>
  );
}
