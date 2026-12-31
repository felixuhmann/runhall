import { createIssueInput, endpoints, isSameAssignment, issueKey } from "@company/shared";
import type { CreateIssueInput, Issue } from "@company/shared";
import { useState } from "react";
import { useShell } from "@/hooks/use-shell";
import { call } from "@/lib/api/call";
import { explain } from "@/lib/api/explain";
import { codeOf } from "@/lib/api/refusal";
import { useChange } from "@/lib/api/use-change";

/** Whether an earlier try, whose answer got lost, already made the issue as it is asked for now. */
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
export function useCreateIssue(action: string, onCreated: (made: Issue) => void) {
  const { workspace } = useShell();
  // The same for every try, so that sending again after a lost answer makes one.
  const [id, setId] = useState(() => crypto.randomUUID());
  const [problem, setProblem] = useState<{ title?: string; form?: string }>({});
  const { mutate, isPending } = useChange(workspace.id, (input: CreateIssueInput) =>
    call(endpoints.createIssue, { workspaceId: workspace.id }, input),
  );
  /** Returns whether it is on its way. */
  const send = (asked: Omit<CreateIssueInput, "id">) => {
    const input = createIssueInput.safeParse({ id, ...asked });
    if (!input.success) {
      const [issue] = input.error.issues;
      setProblem(
        issue?.path[0] === "title" ? { title: issue.message } : { form: issue?.message ?? "" },
      );
      return false;
    }
    setProblem({});
    mutate(input.data, {
      onSuccess: (made) => {
        setId(crypto.randomUUID());
        if (isAsSent(made, input.data)) {
          onCreated(made);
        } else {
          setProblem({
            form: `An earlier try already created ${issueKey(workspace.issuePrefix, made.number)}, before you changed this. ${action} adds this one too.`,
          });
        }
      },
      onError: (error) => {
        if (codeOf(error) === "already_created") {
          setId(crypto.randomUUID());
          setProblem({
            form: `An earlier try already created this issue, and it is in Trash now. ${action} adds it again.`,
          });
        } else {
          setProblem({ form: explain(error) });
        }
      },
    });
    return true;
  };
  return { send, isPending, problem, setProblem };
}
