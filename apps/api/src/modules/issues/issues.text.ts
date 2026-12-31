import {
  NOBODY,
  NO_AGENT,
  NO_CUSTOMER,
  NO_DEAL,
  NO_LABEL,
  NO_PROJECT,
  dueName,
  issueName,
  priorityName,
  statusName,
  NO_MILESTONE,
} from "@company/shared";
import type {
  Change,
  Lookup,
  CustomerName,
  IssuePriority,
  IssueStatus,
  IssueSummary,
  Label,
  Placement,
  ProjectChoice,
} from "@company/shared";
import { idsInWords, isAny, said } from "../tools/wording.text.ts";
import type { WorkEvent } from "./activity.schemas.ts";
import { findIssuesTool, madeLabel } from "./issues.schemas.ts";
import type { NamedFilter } from "./issues.schemas.ts";
import { placementOf } from "./place.rules.ts";

/** A filter as people read it above their own list. The names of its projects, deals and customers come from what was found. */
const filterInWords = (
  {
    status = [],
    priority = [],
    assignee = [],
    agent = [],
    label = [],
    project = [],
    deal = [],
    customer = [],
    due = [],
  }: NamedFilter,
  found: Array<{ project: string | null; deal: string | null; customer: string | null }>,
) => [
  ...status.map((value) => statusName[value]),
  ...priority.map((value) => priorityName[value]),
  ...said(assignee, { me: "Me", none: NOBODY }),
  ...said(agent, { none: NO_AGENT }),
  ...said(label, { none: NO_LABEL }),
  ...idsInWords(
    project,
    found.map((it) => it.project),
    { one: "A project", none: NO_PROJECT },
  ),
  ...(deal.some(isAny) ? ["Any deal"] : []),
  ...idsInWords(
    deal.filter((value) => !isAny(value)),
    found.map((it) => it.deal),
    { one: "A deal", none: NO_DEAL },
  ),
  ...idsInWords(
    customer,
    found.map((it) => it.customer),
    { one: "A customer", none: NO_CUSTOMER },
  ),
  ...due.map((value) => dueName[value]),
];

/** What a card for Trash says of an issue that has some. */
export const SUB_ISSUES = "Its sub-issues";

export function issueLookup(toolName: string, input: unknown, output?: unknown): Lookup | null {
  const isDone = output !== undefined;
  if (toolName === "find_issues") {
    const { data: call } = findIssuesTool.input.safeParse(input);
    const { data: result } = findIssuesTool.output.safeParse(output);
    return call
      ? {
          kind: "issues",
          query: call.words?.trim() || null,
          filter: filterInWords(call, result?.issues ?? []),
          // A refusal is no search that found nothing.
          found: result?.total ?? null,
        }
      : null;
  }
  return toolName === "read_issue"
    ? { kind: "issue", issue: issueName.safeParse(output).data ?? null, isDone }
    : null;
}

export const didToIssue = {
  create_issue: "created",
  change_issue: "changed",
  comment_on_issue: "commented",
} as const;

export const namesOf = (labels: Array<Label>, ids: Array<string>) =>
  labels.flatMap(({ id, name }) => (ids.includes(id) ? [name] : []));
export const forModel = ({
  issue: { key, number, title, status, priority, assignee, dueOn, labelIds, assignment },
  agent,
  labels,
  projects,
  deal,
  customer,
}: {
  issue: IssueSummary & { key: string };
  /** What the one that works on it is called. */
  agent: string | null;
  /** All of the workspace. */
  labels: Array<Label>;
  projects: Array<ProjectChoice>;
  deal: CustomerName | null;
  customer: CustomerName | null;
}) => ({
  key,
  number,
  title,
  status,
  priority,
  assignee: assignee?.name ?? null,
  agent,
  due: dueOn,
  labels: namesOf(labels, labelIds),
  project: null,
  milestone: null,
  ...placementOf(projects, assignment),
  deal: deal && { id: deal.id, name: deal.name },
  customer,
});

export const titled = ({ key, title }: { key: string; title: string }) => `${key} ${title}`;

interface Stands {
  status: IssueStatus;
  priority: IssuePriority;
  assigneeId: string | null;
  assignee: { name: string } | null;
  dueOn: string | null;
  labels: Array<string>;
  place: Placement;
  deal: { name: string } | null;
  customer: CustomerName | null;
}
/** What people and models read about each property, and which changes are about it. */
export const properties: Array<{
  name: string;
  kinds: Array<WorkEvent["kind"]>;
  say: (issue: Stands) => string;
}> = [
  { name: "Status", kinds: ["status"], say: ({ status }) => statusName[status] },
  { name: "Priority", kinds: ["priority"], say: ({ priority }) => priorityName[priority] },
  {
    name: "Assignee",
    kinds: ["assignee", "assignee_left"],
    say: ({ assignee }) => assignee?.name ?? NOBODY,
  },
  { name: "Due", kinds: ["due"], say: ({ dueOn }) => dueOn ?? "No day" },
  { name: "Labels", kinds: ["label"], say: ({ labels }) => labels.join(", ") || NO_LABEL },
  {
    name: "Project",
    kinds: ["project"],
    say: ({ place }) =>
      place ? `${place.project.name}, ${place.milestone?.name ?? NO_MILESTONE}` : NO_PROJECT,
  },
  { name: "Deal", kinds: ["deal"], say: ({ deal }) => deal?.name ?? NO_DEAL },
  { name: "Customer", kinds: ["customer"], say: ({ customer }) => customer?.name ?? NO_CUSTOMER },
];

/** What a card says about each property that a change is about. */
export const changedFields = (events: Array<WorkEvent>, before: Stands, after: Stands) =>
  properties.flatMap(({ name, kinds, say }) =>
    events.some(({ kind }) => kinds.includes(kind))
      ? [{ name, value: `${say(before)} → ${say(after)}` }]
      : [],
  );

export function labelChange(tool: string, output: unknown): Change | null {
  if (tool !== "create_label") {
    return null;
  }
  const saved = madeLabel.safeParse(output).data;
  return { kind: "label", text: saved?.text ?? String(output), isDone: saved !== undefined };
}
