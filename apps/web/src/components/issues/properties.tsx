import type { ChangeIssueInput, Issue } from "@company/shared";
import type { ReactNode } from "react";
import { ParentPicker } from "@/components/issues/issue-picker";
import {
  AssigneePicker,
  DuePicker,
  PriorityPicker,
  StatusPicker,
} from "@/components/issues/pickers";
import type { PickerProps } from "@/components/issues/pickers";
import { useIssueEdit } from "@/hooks/use-issue-edit";
import type { View } from "@/lib/issues";

/** What is known about an issue beside its text. Each choice applies at once. */
export function Properties({ issue, view }: { issue: Issue; view: View }) {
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
        label="Parent"
        issue={issue}
        value={issue.parent}
        change={(from, to) => ({ property: "parent", from, to })}
      >
        {(props) => <ParentPicker {...props} issue={issue} view={view} />}
      </Property>
    </section>
  );
}

/** Shows the choice while it is on its way, and what someone else chose when they were faster. */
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
  const { send, sent, refusal, forget } = useIssueEdit(
    issue,
    ({ from, to }: { from: Value; to: Value }) => change(from, to),
  );
  return (
    <div className="grid gap-1">
      <div className="flex min-w-0 items-center gap-2">
        <span className="w-20 shrink-0 text-sm text-muted-foreground">{label}</span>
        {children({
          value: sent ? sent.to : value,
          onChange: (to, from) => {
            send({ from, to });
          },
          onOpen: forget,
          isPlain: true,
        })}
      </div>
      {refusal ? (
        <p role="alert" className="text-sm text-destructive wrap-anywhere">
          {refusal}
        </p>
      ) : null}
    </div>
  );
}
