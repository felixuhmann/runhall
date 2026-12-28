import {
  NOBODY,
  NO_AGENT,
  NO_LABEL,
  NO_PROJECT,
  dueName,
  issueFilter,
  issueGroup,
  issueLayout,
  issueOrder,
  priorityName,
  statusName,
} from "@company/shared";
import type {
  IssueFilter,
  IssueLayout,
  Label,
  Member,
  NamedAgent,
  ProjectChoice,
} from "@company/shared";
import {
  ArrowUpDown,
  Bot,
  Box,
  CalendarClock,
  Columns3,
  Layers,
  List,
  ListFilter,
  Tag,
  UserRound,
  X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Hint } from "@/components/issues/hint";
import { AssigneeIcon, PriorityIcon, StatusIcon } from "@/components/issues/icons";
import { AgentFace } from "@/components/names";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  groupByName,
  hasFilter,
  hasScope,
  layoutName,
  orderName,
  viewName,
  withoutFilters,
} from "@/lib/issues";
import type { IssueAddress } from "@/lib/issues";

interface Choice {
  value: string;
  name: string;
  icon?: ReactNode;
}
interface Field {
  field: keyof IssueFilter;
  name: string;
  icon: ReactNode;
  choices: Array<Choice>;
  /** What a value is called that is no longer among the choices. */
  gone: string;
}

const { status, priority, due } = issueFilter.shape;

function fieldsOf(
  members: Array<Member>,
  agents: ReadonlyMap<string, NamedAgent>,
  labels: Array<Label>,
  projects: Array<ProjectChoice>,
): Array<Field> {
  return [
    {
      field: "status",
      name: "Status",
      icon: <StatusIcon status="todo" />,
      choices: status.element.options.map((value) => ({
        value,
        name: statusName[value],
        icon: <StatusIcon status={value} />,
      })),
      gone: "",
    },
    {
      field: "priority",
      name: "Priority",
      icon: <PriorityIcon priority="high" />,
      choices: priority.element.options.map((value) => ({
        value,
        name: priorityName[value],
        icon: <PriorityIcon priority={value} />,
      })),
      gone: "",
    },
    {
      field: "assignee",
      name: "Assignee",
      icon: <UserRound aria-hidden />,
      choices: [
        { value: "me", name: "Me", icon: <UserRound aria-hidden /> },
        { value: "none", name: NOBODY, icon: <AssigneeIcon name={undefined} /> },
        ...members.map(({ userId, name }) => ({
          value: userId,
          name,
          icon: <AssigneeIcon name={name} />,
        })),
      ],
      gone: "Former teammate",
    },
    {
      field: "agent",
      name: "Agent",
      icon: <Bot aria-hidden />,
      choices: [
        { value: "none", name: NO_AGENT, icon: <Bot aria-hidden /> },
        ...[...agents.values()].map(({ id, name, face }) => ({
          value: id,
          name,
          icon: <AgentFace face={face} />,
        })),
      ],
      gone: "Unavailable agent",
    },
    {
      field: "label",
      name: "Label",
      icon: <Tag aria-hidden />,
      choices: [
        { value: "none", name: NO_LABEL },
        ...labels.map(({ id, name }) => ({ value: id, name })),
      ],
      gone: "Deleted label",
    },
    {
      field: "project",
      name: "Project",
      icon: <Box aria-hidden />,
      choices: [
        { value: "none", name: NO_PROJECT },
        ...projects.map(({ id, name }) => ({ value: id, name })),
      ],
      gone: "Unavailable project",
    },
    {
      field: "due",
      name: "Due",
      icon: <CalendarClock aria-hidden />,
      choices: due.element.options.map((value) => ({ value, name: dueName[value] })),
      gone: "",
    },
  ];
}

/** What stands on a button on a wide screen only. Its icon has a name for a screen reader. */
export const Words = ({ children }: { children: ReactNode }) => (
  <span className="max-sm:sr-only">{children}</span>
);

function Choose<Value extends string>({
  label,
  icon: Icon,
  options,
  names,
  value,
  onChange,
}: {
  label: string;
  icon: LucideIcon;
  options: ReadonlyArray<Value>;
  names: Record<Value, string>;
  value: Value;
  onChange: (value: Value) => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="outline" size="sm" />}>
        <Icon aria-hidden data-icon="inline-start" />
        <Words>
          {label}: {names[value]}
        </Words>
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuRadioGroup value={value} onValueChange={onChange}>
          {options.map((option) => (
            <DropdownMenuRadioItem key={option} value={option} closeOnClick>
              {names[option]}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Chip({
  words,
  removes,
  onRemove,
}: {
  words: string;
  removes: string;
  onRemove: () => void;
}) {
  return (
    <Badge variant="secondary" className="max-w-full">
      <span className="truncate">{words}</span>
      <button
        type="button"
        aria-label={removes}
        className="-mr-1 rounded-full p-0.5 outline-none hover:bg-foreground/10 focus-visible:ring-2 focus-visible:ring-ring"
        onClick={onRemove}
      >
        <X aria-hidden className="size-3" />
      </button>
    </Badge>
  );
}

const layoutIcon: Record<IssueLayout, LucideIcon> = { list: List, board: Columns3 };

export function Toolbar({
  address,
  onChange,
  isFilterOpen,
  onFilterOpen,
  members,
  agents,
  labels,
  projects,
  children,
}: {
  address: IssueAddress;
  onChange: (next: Partial<IssueAddress>) => void;
  isFilterOpen: boolean;
  onFilterOpen: (isOpen: boolean) => void;
  members: Array<Member>;
  agents: ReadonlyMap<string, NamedAgent>;
  labels: Array<Label>;
  projects: Array<ProjectChoice>;
  /** What can be done with the view. */
  children: ReactNode;
}) {
  const fields = fieldsOf(members, agents, labels, projects).filter(
    ({ field }) => field !== "project" || !address.fromProject,
  );
  const used = fields.filter(({ field }) => address[field].length > 0);
  // Every value comes from the choices of its own field, or stands in the address already.
  const set = (field: keyof IssueFilter, values: Array<string>) => {
    onChange({ [field]: issueFilter.shape[field].parse(values) });
  };
  return (
    <div className="flex flex-wrap items-center gap-2 px-4 pb-3" role="group" aria-label="View">
      <DropdownMenu open={isFilterOpen} onOpenChange={onFilterOpen}>
        <Hint label="Filter" shortcut="F">
          <DropdownMenuTrigger
            render={<Button variant="outline" size="sm" aria-keyshortcuts="f" />}
          >
            <ListFilter aria-hidden data-icon="inline-start" />
            <Words>Filter</Words>
          </DropdownMenuTrigger>
        </Hint>
        <DropdownMenuContent className="w-48">
          {fields.map(({ field, name, icon, choices }) => (
            <DropdownMenuSub key={field}>
              <DropdownMenuSubTrigger>
                {icon}
                {name}
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="max-h-96 max-w-64 overflow-y-auto">
                {choices.map((choice) => {
                  const values: Array<string> = address[field];
                  return (
                    <DropdownMenuCheckboxItem
                      key={choice.value}
                      checked={values.includes(choice.value)}
                      onCheckedChange={(isOn) => {
                        set(
                          field,
                          isOn
                            ? [...values, choice.value]
                            : values.filter((value) => value !== choice.value),
                        );
                      }}
                    >
                      {choice.icon}
                      <span className="truncate">{choice.name}</span>
                    </DropdownMenuCheckboxItem>
                  );
                })}
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <Choose
        label="Group"
        icon={Layers}
        options={issueGroup.options}
        names={groupByName}
        value={address.group}
        onChange={(group) => {
          onChange({ group });
        }}
      />
      <Choose
        label="Order"
        icon={ArrowUpDown}
        options={issueOrder.options}
        names={orderName}
        value={address.order}
        onChange={(order) => {
          onChange({ order });
        }}
      />
      {children}
      <ToggleGroup
        className="ml-auto"
        variant="outline"
        size="sm"
        spacing={0}
        aria-label="Layout"
        value={[address.layout]}
        onValueChange={([layout]) => {
          // Pressing the one that is on would leave none.
          if (layout) {
            onChange({ layout: issueLayout.parse(layout) });
          }
        }}
      >
        {issueLayout.options.map((layout) => {
          const Icon = layoutIcon[layout];
          return (
            <Hint key={layout} label="List or board" shortcut="V">
              <ToggleGroupItem value={layout} aria-keyshortcuts="v">
                <Icon aria-hidden data-icon="inline-start" />
                <Words>{layoutName[layout]}</Words>
              </ToggleGroupItem>
            </Hint>
          );
        })}
      </ToggleGroup>
      {hasFilter(address) ? (
        <div className="flex w-full min-w-0 flex-wrap items-center gap-2">
          {hasScope(address) ? (
            <Chip
              words={`In ${viewName[address.view]}`}
              removes={`Remove In ${viewName[address.view]}`}
              onRemove={() => {
                onChange({ view: "all" });
              }}
            />
          ) : null}
          {used.map(({ field, name, choices, gone }) => (
            <Chip
              key={field}
              words={`${name}: ${address[field]
                .map((value) => choices.find((choice) => choice.value === value)?.name ?? gone)
                .join(", ")}`}
              removes={`Remove filter ${name}`}
              onRemove={() => {
                onChange({ [field]: [] });
              }}
            />
          ))}
          <Button
            variant="ghost"
            size="xs"
            onClick={() => {
              onChange(withoutFilters(address));
            }}
          >
            <X aria-hidden data-icon="inline-start" />
            Clear filters
          </Button>
        </div>
      ) : null}
    </div>
  );
}
