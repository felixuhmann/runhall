import {
  NOBODY,
  NO_AGENT,
  NO_CUSTOMER,
  NO_DEAL,
  NO_LABEL,
  NO_PROJECT,
  dueName,
  issueFilter,
  priorityName,
  statusName,
} from "@company/shared";
import type { IssueFilter } from "@company/shared";
import { Bot, Box, Building2, CalendarClock, Handshake, Tag, UserRound } from "lucide-react";
import type { FilterField } from "@/components/common/filters";
import type { ShownIssues } from "@/features/issues/hooks/use-issue-list";
import { PriorityIcon, StatusIcon } from "@/features/issues/parts/icons";
import { AssigneeIcon } from "@/features/people/parts/assignee-icon";
import { AgentFace } from "@/features/people/parts/names";

const { status, priority, due } = issueFilter.shape;

type Field = FilterField<keyof IssueFilter>;
const statusField: Field = {
  field: "status",
  name: "Status",
  icon: <StatusIcon status="todo" />,
  choices: status.element.options.map((value) => ({
    value,
    name: statusName[value],
    icon: <StatusIcon status={value} />,
  })),
  gone: "",
};
const priorityField: Field = {
  field: "priority",
  name: "Priority",
  icon: <PriorityIcon priority="high" />,
  choices: priority.element.options.map((value) => ({
    value,
    name: priorityName[value],
    icon: <PriorityIcon priority={value} />,
  })),
  gone: "",
};
const dueField: Field = {
  field: "due",
  name: "Due",
  icon: <CalendarClock aria-hidden />,
  choices: due.element.options.map((value) => ({ value, name: dueName[value] })),
  gone: "",
};

/** What a list of issues can be filtered by, except what it is about already. */
export function filterFields({
  address,
  members,
  agents,
  labels,
  projects,
  deals,
  companies,
}: ShownIssues): Array<Field> {
  const fields: Array<Field> = [
    statusField,
    priorityField,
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
    dueField,
  ];
  return fields.filter(({ field }) =>
    field === "project" ? !address.fromProject : field !== "customer" || !address.fromCompany,
  );
}
