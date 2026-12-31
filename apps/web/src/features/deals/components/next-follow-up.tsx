import { NO_FOLLOW_UP } from "@company/shared";
import type { IssueSummary } from "@company/shared";
import { TriangleAlert } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { DueDay } from "@/features/issues/parts/due-day";
import { StatusIcon } from "@/features/issues/parts/icons";
import { useToday } from "@/hooks/use-shell";

/** The open follow-up of a deal that is due first, or that there is none. */
export function NextFollowUp({ next }: { next: IssueSummary | undefined }) {
  const today = useToday();
  return next ? (
    <span title={next.title} className="flex min-w-0 flex-1 items-center gap-2">
      <StatusIcon status={next.status} />
      <span className="sr-only">Follow-up </span>
      <span className="min-w-0 flex-1 truncate">{next.title}</span>
      <DueDay issue={next} today={today} />
    </span>
  ) : (
    <Badge variant="destructive">
      <TriangleAlert aria-hidden data-icon="inline-start" />
      {NO_FOLLOW_UP}
    </Badge>
  );
}
