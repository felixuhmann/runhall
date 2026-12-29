import {
  VIEW_FILTER,
  byId,
  dayIn,
  dueGroup,
  flat,
  givenCustomerOf,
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
  noFilter,
  partOf,
  positionBetween,
  priorityName,
  statusName,
  todayIn,
  uuid,
  viewSettings,
} from "@company/shared";
import type {
  ArrangedGroup,
  Assignment,
  ChangeIssueInput,
  CreateIssueInput,
  CustomerName,
  GroupChange,
  Issue,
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
  Places,
  SavedView,
  ViewSettings,
  Workspace,
} from "@company/shared";
import {
  createLoader,
  createParser,
  createSerializer,
  parseAsArrayOf,
  parseAsBoolean,
  parseAsInteger,
  parseAsStringLiteral,
  useQueryStates,
} from "nuqs";
import type { inferParserType } from "nuqs";
import { useMemo } from "react";
import { useMatch, useParams } from "react-router";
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
const followUpsName = { all: "Follow-ups", mine: "My follow-ups" };

export const groupByName: Record<IssueGroup, string> = {
  status: "Status",
  priority: "Priority",
  assignee: "Assignee",
  agent: "Agent",
  label: "Label",
  project: "Project",
  customer: "Customer",
  due: "Due day",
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

const parseAsId = createParser<string | null>({
  parse: (text) => uuid.safeParse(text).data ?? null,
  serialize: String,
});

/** The list that is open, or the one that an open issue was found in. A default is left out. */
const address = {
  view: parseAsStringLiteral([...issueView.options, "trash"]).withDefault("active"),
  status: listOf(issueFilter.shape.status.element),
  priority: listOf(issueFilter.shape.priority.element),
  assignee: listOf(issueFilter.shape.assignee.element),
  agent: listOf(issueFilter.shape.agent.element),
  label: listOf(issueFilter.shape.label.element),
  project: listOf(issueFilter.shape.project.element),
  deal: listOf(issueFilter.shape.deal.element),
  customer: listOf(issueFilter.shape.customer.element),
  due: listOf(issueFilter.shape.due.element),
  group: parseAsStringLiteral(issueGroup.options).withDefault("status"),
  order: parseAsStringLiteral(issueOrder.options).withDefault("priority"),
  layout: parseAsStringLiteral(issueLayout.options).withDefault("list"),
  /** The project whose issues are open. It is not a filter, so clearing those keeps it. */
  fromProject: parseAsId,
  /** The company whose issues are open, in the same way. */
  fromCompany: parseAsId,
  /** Whether the follow-ups of Sales are open. Then `view` is `mine` or `all`. */
  fromSales: parseAsBoolean.withDefault(false),
  /** The ID of a saved view. Alone it stands for the view as it is now. */
  saved: parseAsId,
  /** The revision that someone began to change. Then everything else here is what they chose. */
  edit: parseAsInteger,
};
export type IssueAddress = inferParserType<typeof address>;
export const readAddress = createLoader(address);
const withAddress = createSerializer(address);
const usual = readAddress("");

/** What an address shows, or null for a saved view that is not among these. */
export function resolveAddress(
  written: IssueAddress,
  views: Array<SavedView>,
): IssueAddress | null {
  const { saved, edit } = written;
  if (saved === null || edit !== null) {
    return written;
  }
  const view = views.find(({ id }) => id === saved);
  return view ? { ...usual, ...view.settings, saved } : null;
}

/** With the first change to a saved view the address holds all of what it showed. */
export const changeOf = (
  shown: IssueAddress,
  next: Partial<IssueAddress>,
  view: SavedView | undefined,
): Partial<IssueAddress> =>
  view && shown.edit === null ? { ...shown, ...next, edit: view.revision } : next;

/**
 * Once `sent` is saved as `revision` the address stands for the view again. What someone changed
 * while that was on its way stays theirs.
 */
export const afterUpdate = (
  written: IssueAddress,
  sent: ViewSettings,
  revision: number,
): Partial<IssueAddress> =>
  JSON.stringify(viewSettings.parse(written)) === JSON.stringify(viewSettings.parse(sent))
    ? { ...usual, saved: written.saved }
    : { edit: revision };

const noViews: Array<SavedView> = [];

type Whose = Pick<IssueAddress, "fromProject" | "fromCompany" | "fromSales">;
/** Whether these are the issues of a project or a company, or the follow-ups, where there are no views. */
export const isWithin = ({ fromProject, fromCompany, fromSales }: Partial<Whose>) =>
  fromSales === true || Boolean(fromProject ?? fromCompany);

/**
 * The list that the address names, with the saved views there are. Within a project, a company or
 * Sales the path says which one.
 */
export function useIssueAddress(views = noViews) {
  const { projectId, companyId } = useParams();
  const isInSales = useMatch("/w/:workspaceId/sales/follow-ups") !== null;
  const [query, setQuery] = useQueryStates(address);
  const written = useMemo((): IssueAddress => {
    const from = {
      fromProject: projectId ?? query.fromProject,
      fromCompany: companyId ?? query.fromCompany,
      fromSales: isInSales || query.fromSales,
    };
    const isMine = from.fromSales && query.view === "mine";
    return isWithin(from) ? { ...query, ...from, view: isMine ? "mine" : "all" } : query;
  }, [projectId, companyId, isInSales, query]);
  const shown = useMemo(() => resolveAddress(written, views), [written, views]);
  const savedView = views.find(({ id }) => id === written.saved);
  return {
    /** Of a saved view that is not there, or not yet, this has only the ID. */
    address: shown ?? written,
    isThere: shown !== null,
    savedView,
    change: (next: Partial<IssueAddress>) => {
      if (shown) {
        void setQuery(changeOf(shown, next, savedView));
      }
    },
    reset: () => {
      void setQuery({ ...usual, saved: written.saved });
    },
    finishUpdate: (sent: ViewSettings, revision: number) => {
      void setQuery((now) => afterUpdate(now, sent, revision));
    },
  };
}

/** A saved view without changes is named by its ID alone, so that a link shows what it is by then. */
const linked = (shown: Partial<IssueAddress>): Partial<IssueAddress> =>
  shown.saved && !shown.edit ? { saved: shown.saved } : shown;

export function issuesPath(workspaceId: string, shown: Partial<IssueAddress> = {}) {
  const { fromProject, fromCompany, fromSales } = shown;
  if (!isWithin(shown)) {
    return withAddress(`/w/${workspaceId}/issues`, linked(shown));
  }
  const where = fromSales
    ? "sales/follow-ups"
    : fromProject
      ? `projects/${fromProject}/issues`
      : `sales/companies/${fromCompany}/issues`;
  return withAddress(`/w/${workspaceId}/${where}`, {
    ...shown,
    ...(fromSales ? null : { view: null }),
    fromProject: null,
    fromCompany: null,
    fromSales: null,
  });
}

/** The follow-ups of all deals by the day they are due, late ones first. */
export const followUpsAddress = {
  fromSales: true,
  view: "all",
  group: "due",
  order: "due",
} as const;
export const followUpsPath = (workspaceId: string, view: "all" | "mine") =>
  issuesPath(workspaceId, { ...followUpsAddress, view });

/** Only the number, so that a link outlives a change of the prefix. */
export const issuePath = (workspaceId: string, number: number, shown: Partial<IssueAddress> = {}) =>
  withAddress(`/w/${workspaceId}/issues/${number}`, {
    ...linked(shown),
    ...(isWithin(shown) && !shown.fromSales ? { view: null } : null),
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
export const viewOf = ({ view }: Pick<IssueAddress, "view">): IssueView =>
  view === "trash" ? "active" : view;

/** Someone who changes a view that is gone keeps their list, but not its name. */
export const titleOf = (
  { view, saved, fromSales }: IssueAddress,
  savedView: SavedView | undefined,
) =>
  fromSales
    ? followUpsName[view === "mine" ? "mine" : "all"]
    : saved === null
      ? viewName[view]
      : (savedView?.name ?? "Saved view");

/** An address, or what a saved view keeps of one. */
type Shown = Omit<IssueAddress, keyof Whose | "saved" | "edit"> & Partial<Whose>;

export const openStatuses = issueStatus.options.filter(isOpen);

/** What stands before the filters someone chose: the project, company or follow-ups, or the view. */
function scopeOf(shown: Shown): IssueFilter {
  if (shown.fromSales) {
    return {
      ...noFilter,
      status: openStatuses,
      deal: ["any"],
      assignee: shown.view === "mine" ? ["me"] : [],
    };
  }
  return isWithin(shown)
    ? {
        ...noFilter,
        project: shown.fromProject ? [shown.fromProject] : [],
        customer: shown.fromCompany ? [shown.fromCompany] : [],
      }
    : VIEW_FILTER[viewOf(shown)];
}

export function arrangementOf(shown: Shown): IssueArrangement {
  const { status, priority, assignee, agent, label, project, deal, customer, due } = shown;
  const { group, order, layout } = shown;
  return {
    filters: [
      scopeOf(shown),
      { status, priority, assignee, agent, label, project, deal, customer, due },
    ],
    group,
    order,
    layout,
  };
}

/** What a saved view began from narrows it like a filter, and goes like one. */
export const hasScope = ({ saved, view }: IssueAddress) => saved !== null && view !== "all";
export const hasFilter = (shown: IssueAddress) =>
  hasScope(shown) || issueFilter.keyof().options.some((field) => shown[field].length > 0);
export const withoutFilters = ({ saved }: IssueAddress): Partial<IssueAddress> =>
  saved === null ? noFilter : { ...noFilter, view: "all" };

/** The day is that of the last answer, so that an open list notices midnight. */
export const lookerAt = (
  me: Me,
  { timeZone }: Workspace,
  answeredAt: number,
): Pick<Looker, "me" | "today"> => ({
  me: me.user.id,
  today: todayIn(timeZone, new Date(answeredAt)),
});

/** What someone already knows about an issue that they add. */
export type IssueStart = Pick<
  CreateIssueInput,
  | "status"
  | "priority"
  | "assigneeId"
  | "dueOn"
  | "labelIds"
  | "assignment"
  | "dealId"
  | "companyId"
  | "parent"
>;

/**
 * What is left when each of these allows only some. An empty one allows everything. A value can
 * come twice, because someone can filter by Me and by their own name.
 */
function allowedBy<Value>(lists: Array<Array<Value>>): Array<Value> {
  const [first = [], ...others] = lists.filter((list) => list.length > 0);
  return [...new Set(first)].filter((value) => others.every((other) => other.includes(value)));
}
const only = <Value>(values: Array<Value>) => (values.length === 1 ? values[0] : undefined);

/** A group as someone saw it. Another person can group the view in another way at any time. */
export interface Within {
  group: IssueGroup;
  key: string;
}

/**
 * An issue that is added in a list, or in one of its groups, belongs there. It starts with what the
 * filters leave no choice about. A follow-up belongs to whoever adds it.
 */
export function startIn(
  shown: Shown,
  { me: userId, today }: { me: string; today: string },
  within?: Within,
): IssueStart {
  const { filters } = arrangementOf(shown);
  const assignees = filters.map(({ assignee }) =>
    assignee.map((value) => (value === "me" ? userId : value)),
  );
  const label = only(allowedBy(filters.map((filter) => filter.label))) ?? "none";
  const project = only(allowedBy(filters.map((filter) => filter.project))) ?? "none";
  const deal =
    only(allowedBy(filters.map((filter) => (filter.deal.includes("any") ? [] : filter.deal)))) ??
    "none";
  const customer = only(allowedBy(filters.map((filter) => filter.customer))) ?? "none";
  const labelIds = label === "none" ? [] : [label];
  const start: IssueStart = {
    status: only(allowedBy(filters.map(({ status }) => status))) ?? "todo",
    priority: only(allowedBy(filters.map(({ priority }) => priority))) ?? "none",
    assigneeId: idOf(only(allowedBy(assignees)) ?? (shown.fromSales ? userId : "none")),
    dueOn: null,
    labelIds,
    assignment: assignmentTo(idOf(project)),
    dealId: idOf(deal),
    companyId: idOf(customer),
    parent: null,
  };
  if (!within) {
    return start;
  }
  const { group, key } = within;
  switch (group) {
    case "status":
      return { ...start, status: issueStatus.parse(key) };
    case "priority":
      return { ...start, priority: issuePriority.parse(key) };
    case "assignee":
      return { ...start, assigneeId: idOf(key) };
    case "label":
      return { ...start, labelIds: key === "none" ? [] : [...new Set([key, ...labelIds])] };
    case "project":
      return { ...start, assignment: assignmentTo(idOf(key)) };
    case "customer":
      return { ...start, companyId: idOf(key) };
    case "due":
      return { ...start, dueOn: dayIn(dueGroup.parse(key), today) ?? null };
    // An agent starts to work as soon as it gets an issue, so nobody adds one there in passing.
    case "agent":
      return start;
  }
}

const idOf = (key: string) => (key === "none" ? null : key);

/** Another project has other milestones, so an issue comes there without one. */
export const assignmentTo = (projectId: string | null): Assignment =>
  projectId === null ? null : { projectId, milestoneId: null };

/**
 * How an issue has to change to stand in another group. Null when it stands there already, for
 * another agent, which would start to work, and for a group of several days.
 */
function groupChange(
  group: IssueGroup,
  issue: IssueSummary,
  from: string,
  to: string,
  today: string,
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
    case "customer":
      return { property: "customer", from: idOf(from), to: idOf(to) };
    case "due": {
      const day = dayIn(dueGroup.parse(to), today);
      return day === undefined ? null : { property: "due", from: issue.dueOn, to: day };
    }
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
  today: string,
): ChangeIssueInput | null {
  const change = groupChange(group, issue, from, to.key, today);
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

/** Where one stands among all of a list, and which are beside it. */
export function placeAmong<Id>(ids: Array<Id>, id: Id) {
  const index = ids.indexOf(id);
  return index === -1
    ? null
    : { position: index + 1, count: ids.length, previous: ids[index - 1], next: ids[index + 1] };
}

/** Where an issue stands among those of a list, and what is beside it. */
export function placeIn(groups: Array<ArrangedGroup>, number: number) {
  return placeAmong(
    flat(groups).map((issue) => issue.number),
    number,
  );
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
    deals: answer.deals,
    companies: answer.companies,
    views: answer.views,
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

/** The day a follow-up is due, beside a deal. */
export const formatDue = (day: string, today: string) => (day === today ? "Today" : formatDay(day));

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

/** What an issue that is open says about its own project and deal. */
export const placesOf = ({ projects, deal }: Pick<Issue, "projects" | "deal">): Places => ({
  projects: byId(projects),
  deals: byId(deal ? [deal] : []),
});

/** Why nobody can set a customer on this issue, or null when somebody can. */
export function whyGiven(
  issue: Pick<IssueSummary, "assignment" | "dealId">,
  places: Places,
  names: ReadonlyMap<string, string>,
): string | null {
  const given = givenCustomerOf(issue, places);
  return (
    given &&
    `The ${given.by} ${given.name} belongs to ${names.get(given.companyId) ?? "a customer"}, and so do all its issues. You can change its customer there.`
  );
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

/** What somebody did with the customer of a project or an issue. */
export const describeCustomer = (
  from: CustomerName | null,
  to: CustomerName | null,
  isShort = false,
) =>
  !to
    ? `removed the customer ${from?.name ?? ""}`
    : isShort || !from
      ? `set the customer to ${to.name}`
      : `changed the customer from ${from.name} to ${to.name}`;

const describeDeal = (from: CustomerName | null, to: CustomerName | null, isShort: boolean) =>
  !to
    ? `took it out of the deal ${from?.name ?? ""}`
    : !from
      ? `added it to the deal ${to.name}`
      : isShort
        ? `moved it to the deal ${to.name}`
        : `moved it from the deal ${from.name} to ${to.name}`;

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
    case "deal":
      return `${who} ${describeDeal(line.from, line.to, isShort)}`;
    case "customer":
      return `${who} ${describeCustomer(line.from, line.to, isShort)}`;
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

export const CUSTOMER_GONE = "This company is no longer there. Your change was not saved.";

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
  if (code === "invalid" && change?.property === "customer") {
    return CUSTOMER_GONE;
  }
  if (code === "invalid" && change?.property === "deal") {
    return "That deal is no longer there. Your change was not saved.";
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
