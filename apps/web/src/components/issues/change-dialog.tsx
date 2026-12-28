import { issueKey } from "@company/shared";
import type { ChangeIssueInput, IssueSummary, Label, Member, ProjectChoice } from "@company/shared";
import { Box, ChartNoAxesColumnIncreasing, CircleDot, Tag, UserRound } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { LabelOptions } from "@/components/issues/labels";
import {
  assigneeOptions,
  priorityOptions,
  projectOptions,
  statusOptions,
} from "@/components/issues/pickers";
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
import { assignmentTo } from "@/lib/issues";
import type { IssueEdit } from "@/lib/queries";

export type Changed = "status" | "priority" | "assignee" | "label" | "project";

interface Change {
  what: Changed;
  words: string;
  shortcut: string;
  /** What the browser calls it. Capital with Shift. */
  key: string;
  icon: LucideIcon;
}
/** What a menu, the bar of a selection and a key can change, in their order. */
export const changes: Array<Change> = [
  { what: "status", words: "Status", shortcut: "S", key: "s", icon: CircleDot },
  {
    what: "priority",
    words: "Priority",
    shortcut: "P",
    key: "p",
    icon: ChartNoAxesColumnIncreasing,
  },
  { what: "assignee", words: "Assignee", shortcut: "A", key: "a", icon: UserRound },
  { what: "label", words: "Labels", shortcut: "L", key: "l", icon: Tag },
  { what: "project", words: "Project", shortcut: "Shift+P", key: "P", icon: Box },
];
export const changeKeys = (ask: (what: Changed) => void) =>
  Object.fromEntries(
    changes.map(({ what, key }) => [
      key,
      () => {
        ask(what);
      },
    ]),
  );

const byName = (_: string, search: string, [name = ""]: Array<string> = []) =>
  name.toLowerCase().includes(search.trim().toLowerCase()) ? 1 : 0;

/** Chooses one value for one issue or for many. Labels apply one by one while it stays open. */
export function ChangeDialog({
  what,
  issues,
  current,
  members,
  labels,
  projects,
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
  const title = `Change ${words} of ${whose}`;
  const list = <Value extends string | null>(
    options: Array<Option<Value>>,
    valueOf: (issue: IssueSummary) => Value,
    change: (from: Value, to: Value, issue: IssueSummary) => ChangeIssueInput,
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
                    .map((issue) => ({ issue, input: change(valueOf(issue), value, issue) })),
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
    project: () =>
      list(
        projectOptions(projects),
        ({ assignment }) => assignment?.projectId ?? null,
        (_, to, { assignment }) => ({
          property: "project",
          from: assignment,
          to: assignmentTo(to),
        }),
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
