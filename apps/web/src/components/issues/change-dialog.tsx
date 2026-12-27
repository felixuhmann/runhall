import { issueKey } from "@company/shared";
import type { ChangeIssueInput, IssueSummary, Label, Member } from "@company/shared";
import type { ReactNode } from "react";
import { LabelOptions } from "@/components/issues/labels";
import { assigneeOptions, priorityOptions, statusOptions } from "@/components/issues/pickers";
import type { Option } from "@/components/issues/pickers";
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { useShell } from "@/hooks/use-shell";
import type { IssueEdit } from "@/lib/queries";

export type Changed = "status" | "priority" | "assignee" | "label";

const words: Record<Changed, string> = {
  status: "status",
  priority: "priority",
  assignee: "assignee",
  label: "labels",
};

const byName = (_: string, search: string, [name = ""]: Array<string> = []) =>
  name.toLowerCase().includes(search.trim().toLowerCase()) ? 1 : 0;

/** Chooses one value for one issue or for many. Labels apply one by one while it stays open. */
export function ChangeDialog({
  what,
  issues,
  current,
  members,
  labels,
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
  onClose: () => void;
  onEdit: (edits: Array<IssueEdit>) => void;
}) {
  const { workspace } = useShell();
  const [first] = issues;
  const whose =
    issues.length === 1 && first
      ? issueKey(workspace.issuePrefix, first.number)
      : `${issues.length} issues`;
  const title = `Change ${words[what]} of ${whose}`;
  const list = <Value extends string | null>(
    options: Array<Option<Value>>,
    valueOf: (issue: IssueSummary) => Value,
    change: (from: Value, to: Value) => ChangeIssueInput,
  ): ReactNode => (
    <Command label={title} filter={byName}>
      <CommandInput placeholder={`${title}…`} />
      <CommandList>
        <CommandEmpty>Nothing has this name.</CommandEmpty>
        <CommandGroup>
          {options.map(({ value, label, icon }) => (
            <CommandItem
              key={value}
              value={value ?? "none"}
              keywords={[label]}
              data-checked={issues.every((issue) => valueOf(issue) === value)}
              onSelect={() => {
                onClose();
                onEdit(
                  issues
                    .filter((issue) => valueOf(issue) !== value)
                    .map((issue) => ({ issue, input: change(valueOf(issue), value) })),
                );
              }}
            >
              {icon}
              <span className="truncate">{label}</span>
            </CommandItem>
          ))}
        </CommandGroup>
      </CommandList>
    </Command>
  );
  const isOn = (id: string) => current.every(({ labelIds }) => labelIds.includes(id));
  const content: Record<Changed, () => ReactNode> = {
    status: () =>
      list(
        statusOptions,
        ({ status }) => status,
        (from, to) => ({ property: "status", from, to }),
      ),
    priority: () =>
      list(
        priorityOptions,
        ({ priority }) => priority,
        (from, to) => ({ property: "priority", from, to }),
      ),
    assignee: () =>
      list(
        assigneeOptions(members),
        ({ assignee }) => assignee?.userId ?? null,
        (from, to) => ({ property: "assignee", from, to }),
      ),
    label: () => (
      <LabelOptions
        labels={labels}
        placeholder={`${title}…`}
        isOn={isOn}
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
    ),
  };
  return (
    <CommandDialog open onOpenChange={onClose} title={title} description="Choose one.">
      {content[what]()}
    </CommandDialog>
  );
}
