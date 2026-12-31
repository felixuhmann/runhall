import { issueKey, progressOf } from "@company/shared";
import { Ban, GitBranch } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { useShell } from "@/hooks/use-shell";
import type { Ties } from "@/features/issues/model/relations";

/** How far the sub-issues of an issue are, and whether it waits for another one. */
export function IssueMarks({ ties: { children, blockers } }: { ties: Ties }) {
  const { workspace } = useShell();
  const { done, of } = progressOf(children);
  const waiting = `Blocked by ${blockers
    .map(({ number }) => issueKey(workspace.issuePrefix, number))
    .join(", ")}`;
  return (
    <>
      {of > 0 ? (
        <Badge variant="secondary" title={`${done} of ${of} sub-issues done`}>
          <GitBranch aria-hidden />
          <span aria-hidden className="tabular-nums">
            {done}/{of}
          </span>
          <span className="sr-only">
            {done} of {of} sub-issues done
          </span>
        </Badge>
      ) : null}
      {blockers.length > 0 ? (
        <span
          title={waiting}
          className="flex shrink-0 items-center gap-1 text-xs font-medium text-destructive"
        >
          <Ban aria-hidden className="size-3.5" />
          <span aria-hidden className="max-sm:hidden @max-4xl/list:hidden">
            Blocked
          </span>
          <span className="sr-only">{waiting}</span>
        </span>
      ) : null}
    </>
  );
}
