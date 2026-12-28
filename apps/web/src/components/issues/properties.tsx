import type { Assignment, ChangeIssueInput, Issue } from "@company/shared";
import { useState } from "react";
import type { ReactNode } from "react";
import { ParentPicker } from "@/components/issues/issue-picker";
import { LabelPicker } from "@/components/issues/labels";
import {
  AssigneePicker,
  DuePicker,
  MilestonePicker,
  PriorityPicker,
  ProjectPicker,
  StatusPicker,
} from "@/components/issues/pickers";
import type { PickerProps } from "@/components/issues/pickers";
import { useIssueEdit } from "@/hooks/use-issue-edit";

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
      <Property
        label="Project"
        issue={issue}
        value={issue.assignment}
        change={(from, to) => ({ property: "project", from, to })}
      >
        {(props) => <ProjectPicker {...props} projects={issue.projects} />}
      </Property>
      {issue.assignment ? (
        <Property<Assignment>
          label="Milestone"
          issue={issue}
          value={issue.assignment}
          change={(from, to) => ({ property: "project", from, to })}
        >
          {(props) => <MilestonePicker {...props} projects={issue.projects} />}
        </Property>
      ) : null}
      <Property
        label="Parent"
        issue={issue}
        value={issue.parent}
        change={(from, to) => ({ property: "parent", from, to })}
      >
        {(props) => <ParentPicker {...props} issue={issue} />}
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
  const { send, isPending, refusal, forget } = useIssueEdit(issue);
  const [chosen, setChosen] = useState(value);
  return (
    <div className="grid gap-1">
      <div className="flex min-w-0 items-center gap-2">
        <span className="w-20 shrink-0 text-sm text-muted-foreground">{label}</span>
        {children({
          value: isPending ? chosen : value,
          onChange: (to, from) => {
            setChosen(to);
            void send(change(from, to));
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
