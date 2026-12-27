import { issueKey } from "@company/shared";
import type { Issue } from "@company/shared";
import { cn } from "cn";
import { Plus } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { AssigneeIcon, StatusIcon } from "@/components/issues/icons";
import { NewIssueDialog } from "@/components/issues/new-issue-dialog";
import { Button } from "@/components/ui/button";
import { useShell } from "@/hooks/use-shell";
import { NOBODY, issuePath, statusName } from "@/lib/issues";
import type { View } from "@/lib/issues";
import { progressOf } from "@/lib/relations";

const ADD = "Add sub-issue";

export function SubIssues({ issue, view }: { issue: Issue; view: View }) {
  const { workspace } = useShell();
  const [isAdding, setIsAdding] = useState(false);
  const children = issue.related.flatMap(({ side, issue: child }) =>
    side === "child" ? [child] : [],
  );
  const { done, of } = progressOf(children);
  const isSplit = children.length > 0;
  return (
    <section
      aria-label="Sub-issues"
      className={cn("text-sm", isSplit && "overflow-hidden rounded-xl border")}
    >
      {/* The button stays the same one, so that it keeps the focus when the first sub-issue comes. */}
      <div className={cn("flex items-center gap-3", isSplit && "h-11 pr-2 pl-4")}>
        {isSplit ? <h2 className="font-semibold">Sub-issues</h2> : null}
        {of > 0 ? (
          <span className="text-muted-foreground tabular-nums">
            {done} of {of} done
          </span>
        ) : null}
        <Button
          variant="ghost"
          size={isSplit ? "icon-sm" : "sm"}
          className={isSplit ? "ml-auto" : "-ml-2.5"}
          aria-label={ADD}
          title={ADD}
          onClick={() => {
            setIsAdding(true);
          }}
        >
          <Plus aria-hidden />
          {isSplit ? null : ADD}
        </Button>
      </div>
      {isSplit ? (
        <ul className="divide-y border-t">
          {children.map(({ id, number, title, status, assignee }) => (
            <li key={id}>
              <Link
                to={issuePath(workspace.id, number, view)}
                title={title}
                className="flex h-10 items-center gap-3 pr-3 pl-4 outline-none hover:bg-muted/40 focus-visible:bg-muted"
              >
                <StatusIcon status={status} />
                <span className="sr-only">{statusName[status]}</span>
                <span className="shrink-0 text-muted-foreground tabular-nums">
                  {issueKey(workspace.issuePrefix, number)}
                </span>
                <span className="min-w-0 flex-1 truncate">{title}</span>
                <span title={assignee?.name ?? NOBODY}>
                  <AssigneeIcon name={assignee?.name} />
                </span>
                <span className="sr-only">{assignee?.name ?? NOBODY}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
      {isAdding ? (
        <NewIssueDialog
          start={{
            status: "todo",
            priority: issue.priority,
            assigneeId: null,
            parent: issue.number,
          }}
          view={view}
          onClose={() => {
            setIsAdding(false);
          }}
        />
      ) : null}
    </section>
  );
}
