import { issueKey } from "@company/shared";
import type { ChangeIssueInput, Issue } from "@company/shared";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { toast } from "sonner";
import { AgentPicker } from "@/components/issues/agent-picker";
import type { SaveText } from "@/components/issues/comment-box";
import { LabelPicker } from "@/components/issues/labels";
import {
  AssigneePicker,
  DuePicker,
  PriorityPicker,
  StatusPicker,
} from "@/components/issues/pickers";
import type { PickerProps } from "@/components/issues/pickers";
import { useIssueEdits } from "@/lib/queries";
import { useShell } from "@/hooks/use-shell";

/** What is known about an issue beside its text. Each choice applies at once. */
export function Properties({ issue, saveText }: { issue: Issue; saveText: SaveText }) {
  const { workspace } = useShell();
  const { assignee, agent } = issue;
  /** An agent reads the issue at once, so what someone just wrote has to be there. */
  const saveBefore = async (choose: () => void) => {
    if (!saveText || (await saveText())) {
      choose();
    } else {
      const key = issueKey(workspace.issuePrefix, issue.number);
      toast.error(`The text of ${key} is not saved, so the agent did not start.`);
    }
  };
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
        label="Agent"
        issue={issue}
        value={issue.agentId}
        change={(from, to) => ({ property: "agent", from, to })}
      >
        {({ onChange, ...props }) => (
          <AgentPicker
            {...props}
            current={agent}
            responsible={assignee?.name}
            onChange={(to, from) => {
              const choose = () => {
                onChange(to, from);
              };
              if (to === null) {
                choose();
              } else {
                void saveBefore(choose);
              }
            }}
          />
        )}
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

function useIsShown() {
  const isShown = useRef(false);
  useEffect(() => {
    isShown.current = true;
    return () => {
      isShown.current = false;
    };
  }, []);
  return () => isShown.current;
}

/**
 * Shows the choice while it is on its way. When someone else was faster it says so and shows what
 * they chose, or in a notice when its author is on another screen by then.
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
  const { mutateAsync, reset, isPending, data: refused } = useIssueEdits(workspace.id).edits;
  const [chosen, setChosen] = useState(value);
  const isShown = useIsShown();
  const choose = async (to: Value, from: Value) => {
    setChosen(to);
    const [late] = await mutateAsync([{ issue, input: change(from, to) }]);
    if (late && !isShown()) {
      toast.error(`${issueKey(workspace.issuePrefix, issue.number)}: ${late.reason}`);
    }
  };
  const [problem] = refused ?? [];
  return (
    <div className="grid gap-1">
      <div className="flex min-w-0 items-center gap-2">
        <span className="w-20 shrink-0 text-sm text-muted-foreground">{label}</span>
        {children({
          value: isPending ? chosen : value,
          onChange: (to, from) => void choose(to, from),
          onOpen: () => {
            if (!isPending) {
              reset();
            }
          },
          isPlain: true,
        })}
      </div>
      {problem ? (
        <p role="alert" className="text-sm text-destructive wrap-anywhere">
          {problem.reason}
        </p>
      ) : null}
    </div>
  );
}
