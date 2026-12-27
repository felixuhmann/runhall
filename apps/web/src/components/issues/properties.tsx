import { endpoints } from "@company/shared";
import type { ChangeIssueInput, Issue } from "@company/shared";
import type { ReactNode } from "react";
import {
  AssigneePicker,
  DuePicker,
  PriorityPicker,
  StatusPicker,
} from "@/components/issues/pickers";
import type { PickerProps } from "@/components/issues/pickers";
import { call, codeOf } from "@/lib/api";
import { describeConflict } from "@/lib/issues";
import { explain } from "@/lib/messages";
import { useIssueChange } from "@/lib/queries";
import { useShell } from "@/hooks/use-shell";

/** What is known about an issue beside its text. Each choice applies at once. */
export function Properties({ issue }: { issue: Issue }) {
  const { assignee } = issue;
  return (
    <section aria-label="Properties" className="grid content-start gap-1">
      <Property
        label="Status"
        property="status"
        issue={issue}
        value={issue.status}
        change={(from, to) => ({ property: "status", from, to })}
      >
        {(props) => <StatusPicker {...props} />}
      </Property>
      <Property
        label="Priority"
        property="priority"
        issue={issue}
        value={issue.priority}
        change={(from, to) => ({ property: "priority", from, to })}
      >
        {(props) => <PriorityPicker {...props} />}
      </Property>
      <Property
        label="Assignee"
        property="assignee"
        issue={issue}
        value={assignee?.userId ?? null}
        change={(from, to) => ({ property: "assignee", from, to })}
      >
        {(props) => <AssigneePicker {...props} former={assignee} />}
      </Property>
      <Property
        label="Due"
        property="due"
        issue={issue}
        value={issue.dueOn}
        change={(from, to) => ({ property: "due", from, to })}
      >
        {(props) => <DuePicker {...props} />}
      </Property>
    </section>
  );
}

/**
 * Shows the choice while it is on its way. When someone else was faster it says so and shows what
 * they chose. It never sends a choice again by itself.
 */
function Property<Value>({
  label,
  property,
  issue,
  value,
  change,
  children,
}: {
  label: string;
  property: ChangeIssueInput["property"];
  issue: Issue;
  value: Value;
  change: (from: Value, to: Value) => ChangeIssueInput;
  children: (props: PickerProps<Value>) => ReactNode;
}) {
  const { workspace } = useShell();
  const target = { workspaceId: workspace.id, number: String(issue.number) };
  const { mutate, reset, variables, isPending, error } = useIssueChange(
    workspace.id,
    issue.number,
    ({ from, to }: { from: Value; to: Value }) =>
      call(endpoints.changeIssue, target, change(from, to)),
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
            reset();
          },
          isPlain: true,
        })}
      </div>
      {error ? (
        <p role="alert" className="text-sm text-destructive wrap-anywhere">
          {codeOf(error) === "changed_elsewhere"
            ? describeConflict(property, issue.activity)
            : explain(error)}
        </p>
      ) : null}
    </div>
  );
}
