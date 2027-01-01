import { createIssueInput, isSameAssignment, issueKey } from "@company/shared";
import type { CreateIssueInput, Issue } from "@company/shared";
import { useCreateIssue } from "@/features/issues/api/mutations";
import { useCreateForm } from "@/hooks/use-create";
import { useShell } from "@/hooks/use-shell";

const isAsSent = (made: Issue, sent: CreateIssueInput) =>
  made.title === sent.title &&
  made.body === sent.body &&
  made.status === sent.status &&
  made.priority === sent.priority &&
  (made.assignee?.userId ?? null) === sent.assigneeId &&
  made.dueOn === sent.dueOn &&
  made.parent === sent.parent &&
  made.dealId === sent.dealId &&
  made.companyId === sent.companyId &&
  isSameAssignment(made.assignment, sent.assignment) &&
  made.labelIds.length === sent.labelIds.length &&
  made.labelIds.every((id) => sent.labelIds.includes(id));

/** Creates issues for a form whose button says `action`, with what is wrong with the last try. */
export function useIssueForm({
  action,
  text,
  onCreated,
}: {
  action: string;
  text: Record<string, string>;
  onCreated: (made: Issue) => void;
}) {
  const { workspace } = useShell();
  return useCreateForm({
    mutation: useCreateIssue(workspace.id),
    schema: createIssueInput,
    what: "issue",
    action,
    text,
    fieldOf: (key) => (key === "title" ? key : undefined),
    nameOf: ({ number }) => issueKey(workspace.issuePrefix, number),
    isAsSent,
    onMade: onCreated,
  });
}
