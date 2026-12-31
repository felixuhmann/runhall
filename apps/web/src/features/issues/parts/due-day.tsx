import { isLate } from "@company/shared";
import type { IssueSummary } from "@company/shared";
import { formatDue } from "@/features/issues/model/wording";

/** When an issue is due. A late one looks late. */
export function DueDay({
  issue,
  today,
}: {
  issue: Pick<IssueSummary, "dueOn" | "status">;
  today: string;
}) {
  if (issue.dueOn === null) {
    return null;
  }
  const late = isLate(issue, today);
  return (
    <span className={late ? "shrink-0 text-destructive" : "shrink-0 text-muted-foreground"}>
      <span className="sr-only">{late ? "Overdue since " : "Due "}</span>
      {formatDue(issue.dueOn, today)}
    </span>
  );
}
