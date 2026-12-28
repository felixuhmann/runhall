import { issueKey } from "@company/shared";
import type { IssueSummary } from "@company/shared";
import { StatusIcon } from "@/components/issues/icons";
import { useShell } from "@/hooks/use-shell";
import { statusName } from "@/lib/issues";

/** What an issue is called and how it stands, for a row that is as wide as it can get. */
export function IssueLabel({
  number,
  title,
  status,
}: Pick<IssueSummary, "number" | "title" | "status">) {
  const { workspace } = useShell();
  return (
    <>
      <StatusIcon status={status} />
      <span className="sr-only">{statusName[status]}</span>
      <span className="shrink-0 text-muted-foreground tabular-nums">
        {issueKey(workspace.issuePrefix, number)}
      </span>
      <span className="truncate">{title}</span>
    </>
  );
}
