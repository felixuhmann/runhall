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
  Tag,
  UserRound,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Choose } from "@/components/common/choose";
import {
  Chip,
  FilterChips,
  FilterChoices,
  ActiveFilters,
  FilterMenu,
} from "@/components/common/filters";
import type { FilterField } from "@/components/common/filters";
import { LayoutToggle } from "@/components/common/segmented";
import { withoutFilters } from "@/features/issues/model/address";
import type { IssueAddress } from "@/features/issues/model/address";
import { hasFilter, hasScope } from "@/features/issues/model/arrangement";
import { groupByName, layoutName, orderName, viewName } from "@/features/issues/model/wording";
import { PriorityIcon, StatusIcon } from "@/features/issues/parts/icons";
import { AssigneeIcon } from "@/features/people/parts/assignee-icon";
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

const layoutIcon: Record<IssueLayout, LucideIcon> = { list: List, board: Columns3 };
const layouts = issueLayout.options.map((value) => ({
  value,
  name: layoutName[value],
  icon: layoutIcon[value],
}));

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
      <FilterMenu opener={{ isOpen: isFilterOpen, onOpen: onFilterOpen }}>
        <FilterChoices fields={fields} values={address} onChange={set} />
      </FilterMenu>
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
      <LayoutToggle
        hint="List or board"
        options={layouts}
        value={address.layout}
        onChange={(layout) => {
          onChange({ layout });
        }}
      />
      {hasFilter(address) ? (
        <ActiveFilters
          className="w-full"
          onClear={() => {
            onChange(withoutFilters(address));
          }}
        >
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
        </ActiveFilters>
      ) : null}
    </div>
  );
}
