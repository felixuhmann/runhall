import { issueKey } from "@company/shared";
import type { IssueSummary, Label, Member, Places, ProjectChoice } from "@company/shared";
import type { ReactNode } from "react";
import { CommandDialog } from "@/components/ui/command";
import type { IssueEdit } from "@/features/issues/api/mutations";
import { ChangeList } from "@/features/issues/components/change-list";
import { CustomerChanges } from "@/features/issues/components/customer-changes";
import { DealChanges } from "@/features/issues/components/deal-changes";
import { changes } from "@/features/issues/model/changes";
import type { Changed } from "@/features/issues/model/changes";
import { assignmentTo } from "@/features/issues/model/move";
import { priorityOptions, statusOptions } from "@/features/issues/parts/pickers";
import { LabelOptions } from "@/features/labels/parts/label-picker";
import { assigneeOptions } from "@/features/people/parts/person-picker";
import { projectOptions } from "@/features/projects/parts/place-pickers";
import { useShell } from "@/hooks/use-shell";

/** The labels that these issues can get. One is on when all of them have it. */
const LabelChanges = ({
  labels,
  placeholder,
  current,
  onEdit,
}: {
  labels: Array<Label>;
  placeholder: string;
  current: Array<IssueSummary>;
  onEdit: (edits: Array<IssueEdit>) => void;
}) => (
  <LabelOptions
    labels={labels}
    placeholder={placeholder}
    isOn={(id) => current.every(({ labelIds }) => labelIds.includes(id))}
    onToggle={(id, added) => {
      onEdit(
        current
          .filter(({ labelIds }) => labelIds.includes(id) !== added)
          .map((issue) => ({
            issue,
            input: { property: "label", from: added ? null : id, to: added ? id : null },
          })),
      );
    }}
  />
);

/** Chooses one value for one issue or for many. Labels apply one by one while it stays open. */
export function ChangeDialog({
  what,
  issues,
  current,
  members,
  labels,
  projects,
  places,
  names,
  onClose,
  onEdit,
}: {
  what: Changed;
  /** As they were when this opened, which is what the person decides on. */
  issues: Array<IssueSummary>;
  /** The same issues as they are now. */
  current: Array<IssueSummary>;
  members: Array<Member>;
  labels: Array<Label>;
  projects: Array<ProjectChoice>;
  /** The projects and deals of these issues. */
  places: Places;
  /** What a company is called, by its ID. */
  names: ReadonlyMap<string, string>;
  onClose: () => void;
  onEdit: (edits: Array<IssueEdit>) => void;
}) {
  const { workspace } = useShell();
  const [first] = issues;
  const whose =
    issues.length === 1 && first
      ? issueKey(workspace.issuePrefix, first.number)
      : `${issues.length} issues`;
  const words = changes.find((each) => each.what === what)?.words.toLowerCase();
  const title = `Change ${words ?? "something"} of ${whose}`;
  const list = {
    title,
    issues,
    onChoose: (edits: Array<IssueEdit>) => {
      onClose();
      onEdit(edits);
    },
  };
  const content: Record<Changed, () => ReactNode> = {
    status: () => (
      <ChangeList
        {...list}
        options={statusOptions}
        readValue={({ status }) => status}
        change={(from, to) => ({ property: "status", from, to })}
      />
    ),
    priority: () => (
      <ChangeList
        {...list}
        options={priorityOptions}
        readValue={({ priority }) => priority}
        change={(from, to) => ({ property: "priority", from, to })}
      />
    ),
    assignee: () => (
      <ChangeList
        {...list}
        options={assigneeOptions(members)}
        readValue={({ assignee }) => assignee?.userId ?? null}
        change={(from, to) => ({ property: "assignee", from, to })}
      />
    ),
    project: () => (
      <ChangeList
        {...list}
        options={projectOptions(projects)}
        readValue={({ assignment }) => assignment?.projectId ?? null}
        change={(_, to, { assignment }) => ({
          property: "project",
          from: assignment,
          to: assignmentTo(to),
        })}
      />
    ),
    deal: () => <DealChanges {...list} />,
    customer: () => <CustomerChanges {...list} places={places} names={names} onClose={onClose} />,
    label: () => (
      <LabelChanges labels={labels} placeholder={`${title}…`} current={current} onEdit={onEdit} />
    ),
  };
  return (
    <CommandDialog open onOpenChange={onClose} title={title} description="Choose one.">
      {content[what]()}
    </CommandDialog>
  );
}
