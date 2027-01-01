import type { RequestCard as Card } from "@company/shared";
import { ChevronRight } from "lucide-react";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { LoadedContent } from "@/features/requests/parts/loaded-content";
import type { ContentQuery } from "@/features/requests/parts/loaded-content";

/** What a decided card was about: questions with their answers, or a call behind a line that opens. */
export function CardDetails({
  card: { kind, answers },
  content,
  isExpanded,
  setIsExpanded,
}: {
  card: Card;
  content: ContentQuery;
  isExpanded: boolean;
  setIsExpanded: (isExpanded: boolean) => void;
}) {
  if (kind === "takeover") {
    return null;
  }
  if (content.data?.kind === "questions") {
    return (
      <dl className="grid gap-2">
        {content.data.questions.map(({ question }, index) => (
          <div key={index} className="wrap-anywhere whitespace-pre-wrap">
            <dt className="text-muted-foreground">{question}</dt>
            <dd className="font-medium empty:hidden">{answers?.[index]}</dd>
          </div>
        ))}
      </dl>
    );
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
      <CollapsibleContent className="mt-3">
        <LoadedContent query={content} />
      </CollapsibleContent>
    </Collapsible>
  );
}
