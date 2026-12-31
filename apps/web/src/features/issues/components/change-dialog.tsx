import { NO_CUSTOMER, NO_DEAL, givenCustomerOf, issueKey } from "@company/shared";
import type {
  ChangeIssueInput,
  IssueSummary,
  Label,
  Member,
  Places,
  ProjectChoice,
} from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import {
  Box,
  Building2,
  ChartNoAxesColumnIncreasing,
  CircleDot,
  Handshake,
  Tag,
  UserRound,
  X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";
import { FirstOptions } from "@/components/common/first-options";
import type { Option } from "@/components/common/picker";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { companiesQuery } from "@/features/customers/api/queries";
import { dealsQuery } from "@/features/deals/api/queries";
import type { IssueEdit } from "@/features/issues/api/mutations";
import { assignmentTo } from "@/features/issues/model/move";
import { whyGiven } from "@/features/issues/model/wording";
import { priorityOptions, statusOptions } from "@/features/issues/parts/pickers";
import { LabelOptions } from "@/features/labels/parts/label-picker";
import { assigneeOptions } from "@/features/people/parts/person-picker";
import { projectOptions } from "@/features/projects/parts/place-pickers";
import { useShell } from "@/hooks/use-shell";

export type Changed =
  | "status"
  | "priority"
  | "assignee"
  | "label"
  | "project"
  | "deal"
  | "customer";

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
  { what: "deal", words: "Deal", shortcut: "Shift+D", key: "D", icon: Handshake },
  { what: "customer", words: "Customer", shortcut: "Shift+C", key: "C", icon: Building2 },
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
  const { data: companies = [] } = useQuery({
    ...companiesQuery(workspace.id),
    enabled: what === "customer",
  });
  const { data: { deals = [] } = {} } = useQuery({
    ...dealsQuery(workspace.id),
    enabled: what === "deal",
  });
  const [text, setText] = useState("");
  const wanted = text.trim().toLowerCase();
  const [first] = issues;
  const whose =
    issues.length === 1 && first
      ? issueKey(workspace.issuePrefix, first.number)
      : `${issues.length} issues`;
  const words = changes.find((each) => each.what === what)?.words.toLowerCase();
  const title = `Change ${words ?? "something"} of ${whose}`;
  const list = <Value extends string | null>(
    options: Array<Option<Value>>,
    valueOf: (issue: IssueSummary) => Value,
    change: (from: Value, to: Value, issue: IssueSummary) => ChangeIssueInput,
    changed = issues,
  ): ReactNode => (
    <Command label={title} shouldFilter={false}>
      <CommandInput value={text} onValueChange={setText} placeholder={`${title}…`} />
      <CommandList>
        <CommandEmpty>Nothing has this name.</CommandEmpty>
        <CommandGroup>
          <FirstOptions
            options={options.filter(({ label }) => label.toLowerCase().includes(wanted))}
          >
            {({ value, label, icon }) => (
              <CommandItem
                key={value}
                value={value ?? "none"}
                data-checked={changed.every((issue) => valueOf(issue) === value)}
                onSelect={() => {
                  onClose();
                  onEdit(
                    changed
                      .filter((issue) => valueOf(issue) !== value)
                      .map((issue) => ({ issue, input: change(valueOf(issue), value, issue) })),
                  );
                }}
              >
                {icon}
                <span className="truncate">{label}</span>
              </CommandItem>
            )}
          </FirstOptions>
        </CommandGroup>
      </CommandList>
    </Command>
  );
  const free = issues.filter((issue) => givenCustomerOf(issue, places) === null);
  const given = issues.length - free.length;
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
    deal: () =>
      list(
        [
          { value: null, label: NO_DEAL, icon: <Handshake aria-hidden /> },
          ...deals
            .filter(({ state }) => state === "open")
            .map(({ id, name, company }) => ({
              value: id,
              label: `${name} · ${company.name}`,
              icon: <Handshake aria-hidden />,
            })),
        ],
        ({ dealId }) => dealId,
        (from, to) => ({ property: "deal", from, to }),
      ),
    customer: () => (
      <>
        {given > 0 ? (
          <p className="px-3 pt-3 text-sm text-muted-foreground">
            {first && issues.length === 1
              ? whyGiven(first, places, names)
              : given === issues.length
                ? "These issues have the customer of their project or deal. You can change it there."
                : given === 1
                  ? "1 of these issues keeps the customer of its project or deal. You can change it there."
                  : `${given} of these issues keep the customer of their project or deal. You can change it there.`}
          </p>
        ) : null}
        {free.length > 0 ? (
          list(
            [
              { value: null, label: NO_CUSTOMER, icon: <Building2 aria-hidden /> },
              ...companies.map(({ id, name }) => ({
                value: id,
                label: name,
                icon: <Building2 aria-hidden />,
              })),
            ],
            ({ companyId }) => companyId,
            (from, to) => ({ property: "customer", from, to }),
            free,
          )
        ) : (
          <div className="flex justify-end p-3">
            <Button variant="outline" onClick={onClose}>
              <X aria-hidden data-icon="inline-start" />
              Close
            </Button>
          </div>
        )}
      </>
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
