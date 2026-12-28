import { NOBODY, issueKey, progressOf } from "@company/shared";
import type { Issue } from "@company/shared";
import { cn } from "cn";
import { Plus } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { ErrorText } from "@/components/feedback";
import { AssigneeIcon } from "@/components/issues/icons";
import { IssueLabel } from "@/components/issues/issue-label";
import { NewIssueDialog } from "@/components/issues/new-issue-dialog";
import { RestoreIssue } from "@/components/issues/restore-issue";
import { Button } from "@/components/ui/button";
import { useShell } from "@/hooks/use-shell";
import { assignmentTo, issuePath, useIssueAddress } from "@/lib/issues";

const ADD = "Add sub-issue";

export function SubIssues({
  issue,
  isGone,
  onDraft,
}: {
  issue: Issue;
  /** Whether nobody can open the issue any more, while something unsaved keeps it on the screen. */
  isGone: boolean;
  /** Tells whether someone is writing a new one. */
  onDraft: (isUnsaved: boolean) => void;
}) {
  const { workspace } = useShell();
  const { address } = useIssueAddress();
  const [isAdding, setIsAdding] = useState(false);
  const children = issue.relations.flatMap(({ side, issue: child }) =>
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
                to={issuePath(workspace.id, number, address)}
                title={title}
                className="flex h-10 items-center gap-3 pr-3 pl-4 outline-none hover:bg-muted/40 focus-visible:bg-muted"
              >
                <IssueLabel number={number} title={title} status={status} />
                <span title={assignee?.name ?? NOBODY} className="ml-auto">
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
          // Never the agent of the parent, because choosing one starts paid work.
          start={{
            status: "todo",
            priority: issue.priority,
            assigneeId: null,
            labelIds: [],
            // Of the same project. Its milestone says when the parent is due, and not this one.
            assignment: assignmentTo(issue.assignment?.projectId ?? null),
            parent: issue.number,
          }}
          labels={issue.labels}
          projects={issue.projects}
          pathOf={(made) => issuePath(workspace.id, made.number, address)}
          onDraft={onDraft}
          notice={
            isGone ? (
              <div className="grid justify-items-start gap-2">
                <ErrorText>{`Someone moved ${issueKey(workspace.issuePrefix, issue.number)} to Trash. Restore it to add this below it, or copy it before you leave.`}</ErrorText>
                <RestoreIssue isSmall number={issue.number} />
              </div>
            ) : null
          }
          onClose={() => {
            setIsAdding(false);
          }}
        />
      ) : null}
    </section>
  );
}
