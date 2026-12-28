import {
  VIEW_FILTER,
  flat,
  isOpen,
  isOpenProject,
  issueFilter,
  issueGroup,
  issueKey,
  issueLayout,
  issueOrder,
  issuePriority,
  issueStatus,
  issueView,
  matches,
  noFilter,
  partOf,
  positionBetween,
  priorityName,
  statusName,
  todayIn,
  uuid,
} from "@company/shared";
import type {
  ArrangedGroup,
  Assignment,
  ChangeIssueInput,
  CreateIssueInput,
  GroupChange,
  IssueActivity,
  IssueArrangement,
  IssueFilter,
  IssueGroup,
  IssueLayout,
  IssueList,
  ObjectiveSummary,
  IssueOrder,
  IssueSide,
  IssueSummary,
  IssueView,
  Looker,
  Me,
  Placement,
  Workspace,
} from "@company/shared";
import {
  createLoader,
  createParser,
  createSerializer,
  parseAsArrayOf,
  parseAsStringLiteral,
  useQueryStates,
} from "nuqs";
import type { inferParserType } from "nuqs";
import { useMemo } from "react";
import { useParams } from "react-router";
import { codeOf } from "./api.ts";
import { explain } from "./messages.ts";
import { addressIn } from "./pages.ts";
import type { Here } from "./pages.ts";

export const viewName: Record<IssueView | "trash", string> = {
  mine: "My issues",
  active: "Active",
  backlog: "Backlog",
  all: "All",
  trash: "Trash",
};

export const groupByName: Record<IssueGroup, string> = {
  status: "Status",
  priority: "Priority",
  assignee: "Assignee",
  agent: "Agent",
  label: "Label",
  project: "Project",
};

export const orderName: Record<IssueOrder, string> = {
  priority: "Priority",
  manual: "By hand",
  newest: "Newest",
  due: "Due date",
};

export const layoutName: Record<IssueLayout, string> = { list: "List", board: "Board" };

/** Leaves out what the schema does not know, so that a changed address opens all the same. */
export const listOf = <Value extends string>(schema: {
  safeParse: (text: string) => { data?: Value | undefined };
}) =>
  parseAsArrayOf(
    createParser<Value>({
      parse: (text) => schema.safeParse(text).data ?? null,
      serialize: String,
    }),
  ).withDefault([]);

/** The list that is open, or the one that an open issue was found in. A default is left out. */
const address = {
  view: parseAsStringLiteral([...issueView.options, "trash"]).withDefault("active"),
  status: listOf(issueFilter.shape.status.element),
  priority: listOf(issueFilter.shape.priority.element),
  assignee: listOf(issueFilter.shape.assignee.element),
  agent: listOf(issueFilter.shape.agent.element),
  label: listOf(issueFilter.shape.label.element),
  project: listOf(issueFilter.shape.project.element),
  due: listOf(issueFilter.shape.due.element),
  group: parseAsStringLiteral(issueGroup.options).withDefault("status"),
  order: parseAsStringLiteral(issueOrder.options).withDefault("priority"),
  layout: parseAsStringLiteral(issueLayout.options).withDefault("list"),
  /** The project whose issues are open. It is not a filter, so clearing those keeps it. */
  fromProject: createParser<string | null>({
    parse: (text) => uuid.safeParse(text).data ?? null,
    serialize: String,
  }),
};
export type IssueAddress = inferParserType<typeof address>;
/** Within a project its own address says which one, and there are no views. */
export function useIssueAddress() {
  const { projectId } = useParams();
  const [shown, setShown] = useQueryStates(address);
  const within = useMemo((): IssueAddress => {
    const fromProject = projectId ?? shown.fromProject;
    return fromProject ? { ...shown, view: "all", fromProject } : shown;
  }, [projectId, shown]);
  return [within, setShown] as const;
}
export const readAddress = createLoader(address);
const withAddress = createSerializer(address);

export const issuesPath = (workspaceId: string, shown: Partial<IssueAddress> = {}) =>
  shown.fromProject
    ? withAddress(`/w/${workspaceId}/projects/${shown.fromProject}/issues`, {
        ...shown,
        view: null,
        fromProject: null,
      })
    : withAddress(`/w/${workspaceId}/issues`, shown);

/** Only the number, so that a link outlives a change of the prefix. */
export const issuePath = (workspaceId: string, number: number, shown: Partial<IssueAddress> = {}) =>
  withAddress(`/w/${workspaceId}/issues/${number}`, {
    ...shown,
    ...(shown.fromProject ? { view: null } : null),
  });

const issueLink = /^issue:([1-9]\d{0,8})$/iu;
/** The number of the issue a Markdown address points to, or undefined for any other address. */
export const linkedIssue = (address: string) => {
  const digits = issueLink.exec(address)?.[1];
  return digits === undefined ? undefined : Number(digits);
};

/** The number when the whole text is the address of an issue in the workspace that is open. */
export const pastedIssue = (text: string, here: Here) =>
  linkedIssue(`issue:${addressIn("issues", text, here)}`);

/** An issue that was opened from Trash stands among the active ones. */
export const viewOf = ({ view }: IssueAddress): IssueView => (view === "trash" ? "active" : view);

/** What someone cannot take away here: the filter of the view, or the project that is open. */
export const scopeOf = (shown: IssueAddress): IssueFilter =>
  shown.fromProject ? { ...noFilter, project: [shown.fromProject] } : VIEW_FILTER[viewOf(shown)];

export function arrangementOf(shown: IssueAddress): IssueArrangement {
  const { status, priority, assignee, agent, label, project, due, group, order, layout } = shown;
  return {
    filters: [scopeOf(shown), { status, priority, assignee, agent, label, project, due }],
    group,
    order,
    layout,
  };
}

export const hasFilter = (shown: IssueAddress) =>
  issueFilter.keyof().options.some((field) => shown[field].length > 0);

/** The day is that of the last answer, so that an open list notices midnight. */
export const lookerAt = (me: Me, { timeZone }: Workspace, answeredAt: number): Looker => ({
  me: me.user.id,
  today: todayIn(timeZone, new Date(answeredAt)),
});

export const isIn = (view: IssueView, issue: IssueSummary, looker: Looker) =>
  matches(issue, VIEW_FILTER[view], looker);

/** What someone already knows about an issue that they add. */
export type IssueStart = Pick<
  CreateIssueInput,
  "status" | "priority" | "assigneeId" | "labelIds" | "assignment" | "parent"
>;

/** An issue that is added in a view or a project, or in one of the groups there, belongs there. */
export function startIn(
  { status: [status = "todo", ...others], assignee, project: [project] }: IssueFilter,
  userId: string,
  within?: { group: IssueGroup; key: string },
): IssueStart {
  const start: IssueStart = {
    status: others.length > 0 ? "todo" : status,
    priority: "none",
    assigneeId: assignee.includes("me") ? userId : null,
    labelIds: [],
    assignment: assignmentTo(project ?? null),
    parent: null,
  };
  switch (within?.group) {
    case "status":
      return { ...start, status: issueStatus.parse(within.key) };
    case "priority":
      return { ...start, priority: issuePriority.parse(within.key) };
    case "assignee":
      return { ...start, assigneeId: idOf(within.key) };
    case "label":
      return { ...start, labelIds: within.key === "none" ? [] : [within.key] };
    case "project":
      return { ...start, assignment: assignmentTo(idOf(within.key)) };
    // An agent starts to work as soon as it gets an issue, so nobody adds one there in passing.
    case "agent":
    case undefined:
      return start;
  }
}

const idOf = (key: string) => (key === "none" ? null : key);

/** Another project has other milestones, so an issue comes there without one. */
export const assignmentTo = (projectId: string | null): Assignment =>
  projectId === null ? null : { projectId, milestoneId: null };

/**
 * How an issue has to change to stand in another group. Null when it stands there already, and for
 * another agent, which would start to work.
 */
function groupChange(
  group: IssueGroup,
  issue: IssueSummary,
  from: string,
  to: string,
): GroupChange | null {
  if (from === to) {
    return null;
  }
  switch (group) {
    case "status":
      return { property: "status", from: issue.status, to: issueStatus.parse(to) };
    case "priority":
      return { property: "priority", from: issue.priority, to: issuePriority.parse(to) };
    case "assignee":
      return { property: "assignee", from: issue.assignee?.userId ?? null, to: idOf(to) };
    case "label":
      return { property: "label", from: idOf(from), to: idOf(to) };
    case "agent":
      return null;
    case "project":
      return { property: "project", from: issue.assignment, to: assignmentTo(idOf(to)) };
  }
}

/**
 * What moving an issue changes, or null when that is nothing. `index` counts the other issues of the
 * group that will stand above it, and matters only in the order by hand.
 */
export function moveIssue(
  { group, order }: Pick<IssueArrangement, "group" | "order">,
  issue: IssueSummary,
  from: string,
  to: ArrangedGroup,
  index: number,
): ChangeIssueInput | null {
  const change = groupChange(group, issue, from, to.key);
  if (order !== "manual") {
    return change;
  }
  if (!change && to.issues[index]?.id === issue.id) {
    return null;
  }
  const others = to.issues.filter(({ id }) => id !== issue.id);
  return {
    property: "position",
    to: positionBetween(others[index - 1], others[index]),
    change,
  };
}

/** Where an issue stands among those of a list, and what is beside it. */
export function placeIn(groups: Array<ArrangedGroup>, number: number) {
  const shown = flat(groups);
  const index = shown.findIndex((issue) => issue.number === number);
  return index === -1
    ? null
    : {
        position: index + 1,
        count: shown.length,
        previous: shown[index - 1]?.number,
        next: shown[index + 1]?.number,
      };
}

const DAY = 24 * 60 * 60 * 1000;

/**
 * Where to go on from the list that this window has. After a day it starts anew, long before an issue
 * that went to Trash is deleted and nobody can say any more that it is gone.
 */
export const sinceOf = (known: IssueList | undefined, answeredAt: number, now = Date.now()) =>
  known && now - answeredAt < DAY ? known.cursor : null;

export function mergeIssues(known: IssueList | undefined, answer: IssueList): IssueList {
  if (answer.all || !known) {
    return answer;
  }
  const issues = new Map(known.issues.map((issue) => [issue.id, issue]));
  for (const id of answer.gone) {
    issues.delete(id);
  }
  for (const issue of answer.issues) {
    issues.set(issue.id, issue);
  }
  return {
    cursor: answer.cursor,
    all: true,
    issuePrefix: answer.issuePrefix,
    issues: [...issues.values()].toSorted((one, other) => other.number - one.number),
    gone: [],
    labels: answer.labels,
    agents: answer.agents,
    projects: answer.projects,
  };
}

/** What someone who leaves should know, or nothing when it does not concern them. */
export function describeLeaving(
  who: string,
  { issues, projects }: Pick<IssueList, "issues" | "projects">,
  objectives: Array<ObjectiveSummary>,
  userId: string,
) {
  const count = issues.filter(
    ({ status, assignee }) => isOpen(status) && assignee?.userId === userId,
  ).length;
  const led = projects.filter(
    ({ status, leadId }) => isOpenProject(status) && leadId === userId,
  ).length;
  const owned = objectives.filter(
    ({ status, lead }) => isOpenProject(status) && lead?.userId === userId,
  ).length;
  return [
    count === 0
      ? ""
      : ` ${who} assigned ${count === 1 ? "1 open issue. It" : `${count} open issues. They`} will have no assignee.`,
    led === 0
      ? ""
      : ` ${who} the lead of ${led === 1 ? "1 open project. It" : `${led} open projects. They`} will have no lead.`,
    owned === 0
      ? ""
      : ` ${who} the owner of ${owned === 1 ? "1 open objective. It" : `${owned} open objectives. They`} will have no owner.`,
  ].join("");
}

const dayAndMonth = { day: "numeric", timeZone: "UTC" } as const;
const short = new Intl.DateTimeFormat("en-GB", { ...dayAndMonth, month: "short" });
const long = new Intl.DateTimeFormat("en-GB", { ...dayAndMonth, month: "long" });
const withYear = new Intl.DateTimeFormat("en-GB", {
  ...dayAndMonth,
  month: "short",
  year: "numeric",
});

/** Such as 5 Jan, or 5 January when `isLong`. Another year than this one is named. */
export function formatDay(day: string, isLong = false, now = new Date()): string {
  const isThisYear = day.startsWith(`${now.getFullYear()}-`);
  return (isThisYear ? (isLong ? long : short) : withYear).format(new Date(day));
}

/** The issues with this in their key or title. One that it names exactly comes first. */
export function matchingIssues(issues: Array<IssueSummary>, prefix: string, text: string) {
  const wanted = text.trim().toLowerCase();
  const keyOf = ({ number }: IssueSummary) => issueKey(prefix, number).toLowerCase();
  const isNamed = (issue: IssueSummary) =>
    keyOf(issue) === wanted || String(issue.number) === wanted;
  const found = issues.filter((issue) =>
    `${keyOf(issue)} ${issue.title.toLowerCase()}`.includes(wanted),
  );
  return [...found.filter(isNamed), ...found.filter((issue) => !isNamed(issue))];
}

/** Everything in the activity except comments, which stand there with their own words. */
export type IssueEvent = Exclude<IssueActivity, { kind: "comment" }>;

const relationText: Record<IssueSide, (key: string, added: boolean) => string> = {
  parent: (key, added) => (added ? `made this a sub-issue of ${key}` : `took this out of ${key}`),
  child: (key, added) => `${added ? "added" : "removed"} the sub-issue ${key}`,
  blocks: (key, added) => `marked this as ${added ? "" : "no longer "}blocking ${key}`,
  blocked_by: (key, added) => `marked this as ${added ? "" : "no longer "}blocked by ${key}`,
  related: (key, added) => `marked this as ${added ? "" : "no longer "}related to ${key}`,
  duplicate_of: (key, added) => `marked this as ${added ? "" : "no longer "}a duplicate of ${key}`,
  duplicated_by: (key, added) => `marked ${key} as ${added ? "" : "no longer "}a duplicate of this`,
};

function describePlace(from: Placement, to: Placement, isShort: boolean): string {
  if (!to) {
    return `took it out of the project ${from?.project.name ?? ""}`;
  }
  if (from?.project.id === to.project.id) {
    return to.milestone
      ? `moved it to the milestone ${to.milestone.name}`
      : `took it out of the milestone ${from.milestone?.name ?? ""}`;
  }
  const place = `${to.project.name}${to.milestone ? `, milestone ${to.milestone.name}` : ""}`;
  return isShort || !from
    ? `moved it to the project ${place}`
    : `moved it from the project ${from.project.name} to ${place}`;
}

/** With `isShort` only what a property became, and not what it was. */
export function describeActivity(line: IssueEvent, prefix: string, isShort = false): string {
  const who = line.by.name;
  switch (line.kind) {
    case "created":
      return `${who} created this issue`;
    case "title":
      return `${who} renamed it from “${line.from}” to “${line.to}”`;
    case "text":
      return `${who} changed the text`;
    case "status":
      return isShort
        ? `${who} moved it to ${statusName[line.to]}`
        : `${who} moved it from ${statusName[line.from]} to ${statusName[line.to]}`;
    case "priority":
      if (line.to === "none") {
        return `${who} removed the priority ${priorityName[line.from]}`;
      }
      return isShort || line.from === "none"
        ? `${who} set priority to ${priorityName[line.to]}`
        : `${who} changed priority from ${priorityName[line.from]} to ${priorityName[line.to]}`;
    case "assignee":
      if (!line.to) {
        return `${who} took it from ${line.from?.name ?? ""}`;
      }
      return isShort || !line.from
        ? `${who} assigned it to ${line.to.name}`
        : `${who} changed the assignee from ${line.from.name} to ${line.to.name}`;
    case "agent":
      if (line.from && line.to && !isShort) {
        return `${who} changed the agent from ${line.from.name} to ${line.to.name}`;
      }
      return line.to
        ? `${who} gave it to ${line.to.name}`
        : `${who} took it from ${line.from?.name}`;
    case "due":
      if (!line.to) {
        return isShort || !line.from
          ? `${who} removed the due day`
          : `${who} removed the due day of ${formatDay(line.from, true)}`;
      }
      return isShort || !line.from
        ? `${who} set the due day to ${formatDay(line.to, true)}`
        : `${who} changed the due day from ${formatDay(line.from, true)} to ${formatDay(line.to, true)}`;
    case "label":
      return `${who} ${line.added ? "added" : "removed"} the label ${line.label.name}`;
    case "project":
      return `${who} ${describePlace(line.from, line.to, isShort)}`;
    case "assignee_left":
      return `${line.who.name} left the workspace, so this issue has no assignee`;
    case "relation":
      return `${who} ${relationText[line.side](issueKey(prefix, line.number), line.added)}`;
    case "trashed":
      return `${who} moved it to Trash`;
    case "restored":
      return `${who} restored it from Trash`;
  }
}

/** Why an agent cannot start. */
export const NO_MODEL =
  "An agent you chose has no model to work with. Pick one in its settings, or in its thread if it has one here. Nothing was saved.";

/**
 * Whether a line can say why a change was refused. Of all relations only “duplicate of” can be, after
 * another original or status.
 */
function concerns(line: IssueEvent, change: NonNullable<ReturnType<typeof partOf>>): boolean {
  switch (line.kind) {
    case "relation":
      return (
        (change.property === "parent" && line.side === "parent") ||
        (change.property === "relation" && line.side === "duplicate_of")
      );
    case "label":
      return change.property === "label" && !line.added && line.label.id === change.from;
    case "assignee_left":
      return change.property === "assignee";
    case "status":
      return change.property === "status" || change.property === "relation";
    default:
      return line.kind === change.property;
  }
}

/** Why a change was not saved. What someone else did instead comes from the newest line about it. */
export function describeRefusal(
  error: Error,
  input: ChangeIssueInput | "trash",
  activity: Array<IssueActivity>,
  prefix: string,
): string {
  const change = input === "trash" ? null : partOf(input);
  const code = codeOf(error);
  if (code === "not_found") {
    return "Someone moved this issue to Trash.";
  }
  if (code === "invalid" && change?.property === "label") {
    return "Someone deleted this label. Your change was not saved.";
  }
  if (code === "invalid" && change?.property === "project") {
    return "That project or milestone is no longer there. Your change was not saved.";
  }
  if (code === "invalid" && change?.property === "agent") {
    return "You can’t use this agent any more. Your change was not saved.";
  }
  if (code === "model_removed") {
    return NO_MODEL;
  }
  if (code === "invalid" && (change?.property === "parent" || change?.property === "relation")) {
    return "That issue is no longer there. Your change was not saved.";
  }
  if (code !== "changed_elsewhere" || !change) {
    return explain(error);
  }
  const line = activity
    .filter((each) => each.kind !== "comment")
    .findLast((each) => concerns(each, change));
  return `${line ? describeActivity(line, prefix, true) : "This changed elsewhere"}. Your change was not saved.`;
}
