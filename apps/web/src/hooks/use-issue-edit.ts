import { endpoints, issueKey } from "@company/shared";
import type { ChangeIssueInput, Issue } from "@company/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { useShell } from "@/hooks/use-shell";
import { call } from "@/lib/api";
import { describeRefusal } from "@/lib/issues";
import { issueQuery, useIssueChange } from "@/lib/queries";

/**
 * Changes one property or relation at once. `refusal` says why that did not work, or a notice does
 * when its author is on another screen by then. It never sends a choice again by itself.
 */
export function useIssueEdit<Input>(issue: Issue, change: (input: Input) => ChangeIssueInput) {
  const { workspace } = useShell();
  const target = { workspaceId: workspace.id, number: String(issue.number) };
  const client = useQueryClient();
  const isShown = useRef(false);
  useEffect(() => {
    isShown.current = true;
    return () => {
      isShown.current = false;
    };
  }, []);
  const describe = (problem: Error, input: Input, { activity }: Issue) =>
    describeRefusal(problem, change(input), activity, workspace.issuePrefix);
  const { mutate, reset, variables, isPending, error } = useIssueChange(
    workspace.id,
    issue.number,
    (input: Input) => call(endpoints.changeIssue, target, change(input)),
    (problem, input) => {
      if (!isShown.current) {
        const now = client.getQueryData(issueQuery(workspace.id, target.number).queryKey) ?? issue;
        const key = issueKey(workspace.issuePrefix, issue.number);
        toast.error(`${key}: ${describe(problem, input, now)}`);
      }
    },
  );
  return {
    send: mutate,
    /** What is on its way. */
    sent: isPending ? variables : null,
    refusal: error ? describe(error, variables, issue) : null,
    forget: () => {
      if (!isPending) {
        reset();
      }
    },
  };
}
