import {
  NOBODY,
  NO_AGENT,
  NO_CUSTOMER,
  NO_DEAL,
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
  CustomerName,
  DealChoice,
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
  Building2,
  CalendarClock,
  Columns3,
  Handshake,
  Layers,
  List,
  ListFilter,
  Tag,
  UserRound,
  X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Chip, FilterChips, FilterChoices } from "@/components/common/filters";
import type { FilterField } from "@/components/common/filters";
import { Hint } from "@/components/common/hint";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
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
} from "@/features/issues/model/issues";
import type { IssueAddress } from "@/features/issues/model/issues";
import { AssigneeIcon, PriorityIcon, StatusIcon } from "@/features/issues/parts/icons";
import { AgentFace } from "@/features/people/parts/names";

const { status, priority, due } = issueFilter.shape;

function fieldsOf(
  members: Array<Member>,
  agents: ReadonlyMap<string, NamedAgent>,
  labels: Array<Label>,
  projects: Array<ProjectChoice>,
  deals: Array<DealChoice>,
  companies: Array<CustomerName>,
): Array<FilterField<keyof IssueFilter>> {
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
      field: "deal",
      name: "Deal",
      icon: <Handshake aria-hidden />,
      choices: [
        { value: "any", name: "Any deal" },
        { value: "none", name: NO_DEAL },
        ...deals.map(({ id, name }) => ({ value: id, name })),
      ],
      gone: "Unavailable deal",
      search: "Find a deal…",
    },
    {
      field: "customer",
      name: "Customer",
      icon: <Building2 aria-hidden />,
      choices: [
        { value: "none", name: NO_CUSTOMER },
        ...companies.map(({ id, name }) => ({ value: id, name })),
      ],
      gone: "Unavailable company",
      search: "Find a company…",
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

export function Choose<Value extends string>({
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
  deals,
  companies,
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
  /** Those that have an issue. */
  deals: Array<DealChoice>;
  /** Those that have an issue or a project here. */
  companies: Array<CustomerName>;
  /** What can be done with the view. */
  children: ReactNode;
}) {
  const fields = fieldsOf(members, agents, labels, projects, deals, companies).filter(({ field }) =>
    field === "project" ? !address.fromProject : field !== "customer" || !address.fromCompany,
  );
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
          <FilterChoices fields={fields} values={address} onChange={set} />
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
          <FilterChips fields={fields} values={address} onChange={set} />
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
