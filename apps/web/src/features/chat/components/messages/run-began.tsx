import { MessagePrimitive } from "@assistant-ui/react";
import { happenedInWords, newsInWords } from "@company/shared";
import { ChevronRight, Clock, Eye, Zap } from "lucide-react";
import type { Ref } from "react";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import type { RunBegan as Began } from "@/features/routines/model/routines";
import { formatDayAndTime } from "@/lib/format/time";

/** Stands where a question would. It keeps the instruction, also after the routine changed. */
export function RunBegan({
  began: { text, startedBy, happened, news, isBack, lateAt },
  ref,
}: {
  began: Began;
  ref: Ref<HTMLDivElement> | undefined;
}) {
  const Icon = happened ? Zap : news ? Eye : Clock;
  return (
    <MessagePrimitive.Root ref={ref} className="scroll-mt-6 text-sm text-muted-foreground">
      <Collapsible>
        <CollapsibleTrigger className="group/line flex items-center gap-2 rounded-sm text-left outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50">
          <Icon aria-hidden className="size-4 shrink-0" />
          <span className="min-w-0 wrap-anywhere">
            {isBack ? "Came back" : "Started"}{" "}
            {startedBy === "hand"
              ? "by hand"
              : lateAt
                ? `late · ${formatDayAndTime(lateAt)}`
                : happened
                  ? "when"
                  : news
                    ? "because"
                    : "by itself"}
            {happened ? `${lateAt ? " ·" : ""} ${happenedInWords(happened)}` : null}
            {news ? ` ${newsInWords(news)}` : null}
          </span>
          <ChevronRight
            aria-hidden
            className="size-3.5 shrink-0 transition-transform group-data-panel-open/line:rotate-90"
          />
        </CollapsibleTrigger>
        <CollapsibleContent className="mt-2 rounded-lg border bg-muted/40 px-4 py-3 wrap-anywhere whitespace-pre-wrap">
          {text}
        </CollapsibleContent>
      </Collapsible>
    </MessagePrimitive.Root>
  );
}
