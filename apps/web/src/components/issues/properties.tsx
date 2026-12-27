import { endpoints, issueKey } from "@company/shared";
import type { ChangeIssueInput, Issue } from "@company/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import { toast } from "sonner";
import { LabelPicker } from "@/components/issues/labels";
import {
  AssigneePicker,
  DuePicker,
  PriorityPicker,
  StatusPicker,
} from "@/components/issues/pickers";
import type { PickerProps } from "@/components/issues/pickers";
import { call } from "@/lib/api";
import { describeRefusal } from "@/lib/issues";
import { issueQuery, useIssueChange } from "@/lib/queries";
import { useShell } from "@/hooks/use-shell";

/** What is known about an issue beside its text. Each choice applies at once. */
export function Properties({ issue }: { issue: Issue }) {
  const { assignee } = issue;
  return (
    <section aria-label="Properties" className="grid content-start gap-1">
      <Property
        label="Status"
        issue={issue}
        value={issue.status}
        change={(from, to) => ({ property: "status", from, to })}
      >
        {(props) => <StatusPicker {...props} />}
      </Property>
      <Property
        label="Priority"
        issue={issue}
        value={issue.priority}
        change={(from, to) => ({ property: "priority", from, to })}
      >
        {(props) => <PriorityPicker {...props} />}
      </Property>
      <Property
        label="Assignee"
        issue={issue}
        value={assignee?.userId ?? null}
        change={(from, to) => ({ property: "assignee", from, to })}
      >
        {(props) => <AssigneePicker {...props} former={assignee} />}
      </Property>
      <Property
        label="Due"
        issue={issue}
        value={issue.dueOn}
        change={(from, to) => ({ property: "due", from, to })}
      >
        {(props) => <DuePicker {...props} />}
      </Property>
      <Property
        label="Labels"
        issue={issue}
        value={issue.labelIds}
        change={(from, to) => ({
          property: "label",
          from: from.find((id) => !to.includes(id)) ?? null,
          to: to.find((id) => !from.includes(id)) ?? null,
        })}
      >
        {(props) => <LabelPicker {...props} labels={issue.labels} />}
      </Property>
    </section>
  );
}

/**
 * Shows the choice while it is on its way. When someone else was faster it says so and shows what
 * they chose, or in a notice when its author is on another screen by then. It never sends a choice
 * again by itself.
 */
function Property<Value>({
  label,
  issue,
  value,
  change,
  children,
}: {
  label: string;
  issue: Issue;
  value: Value;
  change: (from: Value, to: Value) => ChangeIssueInput;
  children: (props: PickerProps<Value>) => ReactNode;
}) {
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
  const describe = (problem: Error, { from, to }: { from: Value; to: Value }, now: Issue) =>
    describeRefusal(problem, change(from, to), now.activity);
  const { mutate, reset, variables, isPending, error } = useIssueChange(
    workspace.id,
    issue.number,
    ({ from, to }: { from: Value; to: Value }) =>
      call(endpoints.changeIssue, target, change(from, to)),
    (problem, sent) => {
      if (!isShown.current) {
        const now = client.getQueryData(issueQuery(workspace.id, target.number).queryKey) ?? issue;
        const key = issueKey(workspace.issuePrefix, issue.number);
        toast.error(`${key}: ${describe(problem, sent, now)}`);
      }
    },
  );
  return (
    <div className="grid gap-1">
      <div className="flex min-w-0 items-center gap-2">
        <span className="w-20 shrink-0 text-sm text-muted-foreground">{label}</span>
        {children({
          value: isPending ? variables.to : value,
          onChange: (to, from) => {
            mutate({ from, to });
          },
          onOpen: () => {
            if (!isPending) {
              reset();
            }
          },
          isPlain: true,
        })}
      </div>
      {error ? (
        <p role="alert" className="text-sm text-destructive wrap-anywhere">
          {describe(error, variables, issue)}
        </p>
      ) : null}
    </div>
  );
}
