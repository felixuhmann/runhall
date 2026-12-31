import { issueKey, progressOf } from "@company/shared";
import type { Issue } from "@company/shared";
import { cn } from "cn";
import { Plus } from "lucide-react";
import { useState } from "react";
import { ErrorText } from "@/components/common/feedback";
import { Button } from "@/components/ui/button";
import { IssueLine } from "@/features/issues/components/issue-line";
import { NewIssueDialog } from "@/features/issues/components/new-issue-dialog";
import { RestoreIssue } from "@/features/issues/components/restore-issue";
import { useIssueAddress } from "@/features/issues/hooks/use-issue-address";
import { issuePath } from "@/features/issues/model/address";
import { assignmentTo } from "@/features/issues/model/move";
import { useShell } from "@/hooks/use-shell";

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
          {children.map((child) => (
            <IssueLine key={child.id} issue={child} address={address} />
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
            dueOn: null,
            labelIds: [],
            // Of the same project. Its milestone says when the parent is due, and not this one.
            assignment: assignmentTo(issue.assignment?.projectId ?? null),
            dealId: issue.dealId,
            companyId: issue.customer?.id ?? null,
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
