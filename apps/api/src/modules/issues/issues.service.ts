import {
  SEARCH_LIMIT,
  byId,
  clashOf,
  customerOf,
  givenCustomerOf,
  isOpen,
  isSameAssignment,
  partOf,
  readIssueKey,
  withNames,
} from "@company/shared";
import type {
  Assignment,
  ChangeIssueInput,
  Clash,
  CreateIssueInput,
  CustomerName,
  Issue,
  IssueList,
  IssueMatch,
  IssueSide,
  IssueSummary,
  PageTextInput,
  Placement,
  Places,
  ProjectChoice,
  SavePageInput,
  RelationSide,
  TrashedIssue,
} from "@company/shared";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { byPerson } from "../../database/actors.ts";
import type { Signer } from "../../database/actors.ts";
import { enter } from "../../database/gate.ts";
import type { Entry } from "../../database/gate.ts";
import type { Wanted } from "../../database/ranking.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { Problem } from "../../platform/problem.ts";
import { checkAgent } from "../agents/agents.service.ts";
import { chosenCustomer } from "../customers/customers.service.ts";
import { daysLeft, nextRevision } from "../pages/pages.rules.ts";
import { snippetOf } from "../search/search.rules.ts";
import { relationAt, sideAt, workEvent } from "./activity.rules.ts";
import type { Relation, RelationChange, WorkEvent } from "./activity.rules.ts";
import type { Among } from "./issues.repository.ts";

export interface Target {
  workspaceId: string;
  number: number;
}

export type IssueRow = NonNullable<Awaited<ReturnType<WorkspaceRecords["issues"]["find"]>>>;
type SummaryRow = Awaited<ReturnType<WorkspaceRecords["issues"]["changed"]>>["rows"][number];

export const toSummary = ({
  id,
  number,
  title,
  status,
  priority,
  assignee,
  agentId,
  dueOn,
  parent,
  pointsTo,
  labelIds,
  assignment,
  dealId,
  companyId,
  position,
}: SummaryRow): IssueSummary => ({
  id,
  number,
  title,
  status,
  priority,
  assignee,
  agentId,
  dueOn,
  parent,
  pointsTo,
  labelIds,
  assignment,
  dealId,
  companyId,
  position,
});

/** All that are not in Trash, the newest first. */
export const allIssues = async ({ issues }: WorkspaceRecords) =>
  (await issues.changed(null)).rows.map(toSummary);

/** What gives an issue its customer: all projects, and of the deals only these. */
export async function placesAmong(
  { deals }: WorkspaceRecords,
  projects: Array<ProjectChoice>,
  dealIds: Array<string | null>,
): Promise<Places> {
  const known = [];
  for (const id of new Set(dealIds)) {
    known.push((id !== null && (await deals.choice(id))) || []);
  }
  return { projects: byId(projects), deals: byId(known.flat()) };
}

/** The customer that counts for an issue. Its deal has to be among the places. */
export async function customerNow(
  { companies }: WorkspaceRecords,
  issue: Pick<IssueSummary, "assignment" | "dealId" | "companyId">,
  places: Places,
): Promise<CustomerName | null> {
  const id = customerOf(issue, places);
  const company = id === null ? undefined : await companies.find(id);
  return company && !company.trashedAt ? { id: company.id, name: company.name } : null;
}

/** Why an issue cannot have both this project and this deal, or null when it can. */
export async function clashNow(
  { companies }: WorkspaceRecords,
  issue: Pick<IssueSummary, "assignment" | "dealId">,
  places: Places,
): Promise<Clash | null> {
  const clash = clashOf(issue, places);
  if (!clash) {
    return null;
  }
  const named = async ({ name, companyId }: (typeof clash)["project"]) => ({
    name,
    customer: (await companies.find(companyId))?.name ?? "",
  });
  return { project: await named(clash.project), deal: await named(clash.deal) };
}

async function describeIssue({ records }: Pick<Entry, "records">, row: IssueRow): Promise<Issue> {
  const projects = await records.projects.choices();
  const places = await placesAmong(records, projects, [row.dealId]);
  return {
    ...toSummary(row),
    agent: row.agent,
    threads: await records.threads.workOn({ kind: "issue", number: row.number }),
    body: row.body,
    revision: row.revision,
    lastEdit: {
      by: { name: row.savedBy, face: row.savedByFace },
      at: row.savedAt.toISOString(),
    },
    labels: await records.labels.all(),
    projects,
    deal: [...places.deals.values()][0] ?? null,
    customer: await customerNow(records, row, places),
    activity: await records.issues.activity(row.id),
    relations: await records.issues.relations(row.number),
    news: row.news,
    following: row.follower?.following ?? false,
    seen: row.follower?.seen ?? null,
  };
}

/** An issue in Trash gives the same answer as one that is missing. */
export async function liveIssue({ records }: Entry, number: number): Promise<IssueRow> {
  const row = await records.issues.find({ number });
  if (!row || row.trashedAt) {
    throw new Problem("not_found");
  }
  return row;
}

export const describeNow = async (entry: Entry, number: number) =>
  describeIssue(entry, await liveIssue(entry, number));

/** FOR-12 puts that issue first. With `among`, only these issues can be found. */
export async function searchIssues(
  { records: { issues }, workspace: { issuePrefix } }: Pick<Entry, "records" | "workspace">,
  query: string,
  wanted: Wanted,
  length: number,
  among: Among | null = null,
): Promise<{ total: number; issues: Array<IssueMatch> }> {
  const number = readIssueKey(query, issuePrefix);
  const named = number === null ? null : await issues.find({ number });
  const isThere = named && !named.trashedAt && (!among || among.ids.includes(named.id));
  const exact = isThere ? named : null;
  const { total, rows, nameOf } = await issues.search(wanted, SEARCH_LIMIT, {
    first: exact?.id ?? null,
    among,
  });
  const found = rows.map((row) => ({
    ...toSummary(row),
    snippet: snippetOf(withNames(row.text, nameOf), row.found, length),
    isExact: row.id === exact?.id,
  }));
  if (!exact || found[0]?.isExact) {
    return { total, issues: found };
  }
  const first = { ...toSummary(exact), snippet: snippetOf(exact.body, [], length), isExact: true };
  return { total: total + 1, issues: [first, ...found].slice(0, SEARCH_LIMIT) };
}

/** Needs either workspace lock, so that nobody chosen here can go in between. */
async function checkAssignee(records: WorkspaceRecords, userId: string) {
  if (!(await records.member(userId))) {
    throw new Problem("invalid");
  }
}

/** Needs either workspace lock, so that no label chosen here can be deleted in between. */
async function checkLabels(records: WorkspaceRecords, ids: Array<string>) {
  const known = new Set((await records.labels.all()).map(({ id }) => id));
  if (!ids.every((id) => known.has(id))) {
    throw new Problem("invalid");
  }
}

export function listIssues(
  { database }: Runtime,
  actor: Actor,
  workspaceId: string,
  since: string | null,
): Promise<IssueList> {
  return enter(
    database,
    { userId: actor.id, workspaceId, isSnapshot: true },
    async ({ records, workspace: { issuePrefix } }) => {
      const { cursor, rows } = await records.issues.changed(since);
      return {
        cursor,
        all: since === null,
        issuePrefix,
        issues: rows.filter(({ trashedAt }) => !trashedAt).map(toSummary),
        gone: rows.filter(({ trashedAt }) => trashedAt).map(({ id }) => id),
        labels: await records.labels.all(),
        agents: await records.issues.agents(),
        projects: await records.projects.choices(),
        deals: await records.deals.ofIssues(),
        companies: await records.companies.ofWork(),
        views: await records.views.all("issue"),
      };
    },
  );
}

/**
 * The names of a project and a milestone. The project cannot be in Trash and has that milestone.
 * Needs either workspace lock, so that neither can go in between.
 */
export function placementOf(projects: Array<ProjectChoice>, assignment: Assignment): Placement {
  if (!assignment) {
    return null;
  }
  const project = projects.find(({ id }) => id === assignment.projectId);
  const milestone = project?.milestones.find(({ id }) => id === assignment.milestoneId) ?? null;
  if (!project || (assignment.milestoneId !== null && !milestone)) {
    throw new Problem("invalid");
  }
  return { project: { id: project.id, name: project.name }, milestone };
}

/** The other issue of a relation has to be there, and not in Trash. */
async function checkOther({ issues }: WorkspaceRecords, number: number) {
  const other = await issues.find({ number });
  if (!other || other.trashedAt) {
    throw new Problem("invalid");
  }
}

/** Adds or removes a relation and says so on both issues, except on one that is about to be purged. */
async function saveRelation(
  { issues }: WorkspaceRecords,
  by: Signer,
  relation: Relation,
  added: boolean,
) {
  await (added ? issues.relate(relation) : issues.unrelate(relation));
  const { source, target } = relation;
  for (const [number, other] of [
    [source, target],
    [target, source],
  ] as const) {
    const id = await issues.idOf(number);
    if (id) {
      const detail = { side: sideAt(number, relation), number: other, added };
      await issues.record(by, id, { kind: "relation", detail });
      if (number === source) {
        await issues.touch([id]);
      }
    }
  }
}

/**
 * Needs the lock on the parent and then the one on the counter. Whoever creates an issue follows it,
 * and an assignment is news. No loop is possible, because nothing points to a new issue.
 */
export async function openIssue(
  records: WorkspaceRecords,
  by: Signer,
  input: CreateIssueInput,
): Promise<number> {
  const { id, assigneeId, parent } = input;
  const number = await records.issues.create(by, input);
  await records.comments.follow(id, [by.id], 0);
  if (assigneeId !== null && assigneeId !== by.id) {
    await recordChange(records, by, id, {
      kind: "assignee",
      detail: { from: null, to: assigneeId },
    });
  }
  if (parent !== null) {
    await saveRelation(records, by, relationAt(number, "parent", parent), true);
  }
  return number;
}

/**
 * Takes the counter before it looks for the ID. So of two requests with one ID the second finds the
 * issue, and a request that fails gives its number back. The parent is locked before the counter,
 * because nobody waits for an issue while others wait for a number.
 */
export function createIssue(
  { database }: Runtime,
  actor: Actor,
  workspaceId: string,
  input: CreateIssueInput,
): Promise<Issue> {
  return enter(database, { userId: actor.id, workspaceId, lock: "shared" }, async (entry) => {
    const { issues } = entry.records;
    if (input.parent !== null) {
      await issues.lock(input.parent);
    }
    await issues.lockCounter();
    const known = await issues.find({ id: input.id });
    if (known?.trashedAt) {
      throw new Problem("already_created");
    }
    if (known) {
      return describeIssue(entry, known);
    }
    if (input.assigneeId !== null) {
      await checkAssignee(entry.records, input.assigneeId);
    }
    const labelIds = [...new Set(input.labelIds)];
    await checkLabels(entry.records, labelIds);
    const projects = await entry.records.projects.choices();
    placementOf(projects, input.assignment);
    const places = await placesAmong(entry.records, projects, [input.dealId]);
    if (input.dealId !== null && !places.deals.has(input.dealId)) {
      throw new Problem("invalid");
    }
    const clash = await clashNow(entry.records, input, places);
    if (clash) {
      throw new Problem("two_customers", { clash });
    }
    const given = givenCustomerOf(input, places);
    if (given !== null && input.companyId !== null && input.companyId !== given.companyId) {
      throw new Problem("customer_given");
    }
    const companyId = given === null ? input.companyId : null;
    await chosenCustomer(entry.records, companyId);
    if (input.parent !== null) {
      await checkOther(entry.records, input.parent);
    }
    const number = await openIssue(entry.records, byPerson(actor), {
      ...input,
      labelIds,
      companyId,
    });
    return describeNow(entry, number);
  });
}

export function readIssue(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, number }: Target,
): Promise<Issue> {
  return enter(database, { userId: actor.id, workspaceId, isSnapshot: true }, (entry) =>
    describeNow(entry, number),
  );
}

const COLUMNS = {
  status: "status",
  priority: "priority",
  assignee: "assigneeId",
  agent: "agentId",
  due: "dueOn",
  parent: "parent",
  deal: "dealId",
  customer: "companyId",
} as const;
/** In the order of their lines in the activity. */
const PROPERTIES = ["agent", "status", "priority", "assignee", "due"] as const;

type Wished = Partial<
  PageTextInput &
    Pick<
      CreateIssueInput,
      | "status"
      | "priority"
      | "assigneeId"
      | "dueOn"
      | "labelIds"
      | "parent"
      | "assignment"
      | "dealId"
      | "companyId"
    > &
    Pick<IssueRow, "agentId" | "position"> & {
      /** “Duplicate of” also sets the status, whatever else is wished. */
      relation: RelationChange & { side: RelationSide };
    }
>;

export const originalOf = ({ pointsTo }: IssueRow) =>
  pointsTo.find(({ kind }) => kind === "duplicate")?.number ?? null;

const relationEvent = (
  side: "parent" | "duplicate_of",
  number: number | null,
  added: boolean,
): Array<WorkEvent> =>
  number === null ? [] : [{ kind: "relation", detail: { side, number, added } }];

/**
 * Whether a new relation would lead an issue back to itself. Needs the workspace alone: two changes
 * that each look fine can close a loop together, also when they have no issue in common.
 */
export function closesLoop(
  { issues }: WorkspaceRecords,
  number: number,
  side: IssueSide,
  other: number,
) {
  const { source, kind, target } = relationAt(number, side, other);
  return issues.leads(kind, target, source);
}

/**
 * What a change does to the project, the deal and the customer of an issue. Only `wished` changes the
 * customer that is set on it, and only where that counts. The event says when the customer that people
 * see is another one afterwards, also because of another project or deal. Whoever changes neither of
 * these two is not stopped by a customer that one of them got since.
 */
async function plannedPlace(
  records: WorkspaceRecords,
  row: IssueRow,
  { assignment, dealId }: Pick<IssueRow, "assignment" | "dealId">,
  wished: string | null | undefined,
): Promise<{
  values: Partial<Pick<IssueRow, "assignment" | "dealId" | "companyId">>;
  events: Array<WorkEvent>;
}> {
  const projects = await records.projects.choices();
  const places = await placesAmong(records, projects, [row.dealId, dealId]);
  const events: Array<WorkEvent> = [];
  const isAssigned = !isSameAssignment(assignment, row.assignment);
  const isOtherDeal = dealId !== row.dealId;
  if (isAssigned) {
    const [from, to] = [row.assignment, assignment].map((each) => placementOf(projects, each));
    events.push({ kind: "project", detail: { from: from ?? null, to: to ?? null } });
  }
  if (isOtherDeal) {
    const dealNamed = (id: string | null) => {
      const deal = id === null ? null : places.deals.get(id);
      if (deal === undefined) {
        throw new Problem("invalid");
      }
      return deal && { id: deal.id, name: deal.name };
    };
    events.push({
      kind: "deal",
      detail: { from: dealNamed(row.dealId), to: dealNamed(dealId) },
    });
  }
  if (isOtherDeal || assignment?.projectId !== row.assignment?.projectId) {
    const clash = await clashNow(records, { assignment, dealId }, places);
    if (clash) {
      throw new Problem("two_customers", { clash });
    }
  }
  const given = givenCustomerOf({ assignment, dealId }, places);
  if (wished !== undefined && given !== null && wished !== given.companyId) {
    throw new Problem("customer_given");
  }
  const companyId = wished === undefined || given !== null ? row.companyId : wished;
  const isSet = companyId !== row.companyId;
  if (isSet) {
    await chosenCustomer(records, companyId);
  }
  const from = await customerNow(records, row, places);
  const to = await customerNow(records, { assignment, dealId, companyId }, places);
  if (from?.id !== to?.id) {
    events.push({ kind: "customer", detail: { from, to } });
  }
  return {
    values: {
      ...(isAssigned && { assignment }),
      ...(isOtherDeal && { dealId }),
      ...(isSet && { companyId }),
    },
    events,
  };
}

/**
 * What it takes to give an issue these values. It writes nothing, and what is so already is no
 * change. Needs the lock of the issue and its row as it is under that lock, so of two changes the
 * second sees the first. A new assignee has to be a member, and a new label has to exist. A new
 * parent or relation also needs what `closesLoop` needs, and an issue has one original at most.
 */
export async function plannedChange(records: WorkspaceRecords, row: IssueRow, wished: Wished) {
  const { relation } = wished;
  const isNewRelation =
    relation !== undefined &&
    (await records.issues.isRelated(relationAt(row.number, relation.side, relation.number))) !==
      relation.added;
  const isOriginal = relation?.side === "duplicate_of";
  const {
    title,
    body,
    status,
    priority,
    assigneeId,
    agentId,
    dueOn,
    labelIds,
    assignment,
    dealId,
    parent,
    position,
  } = {
    ...row,
    ...wished,
    ...(isOriginal && relation.added && { status: "duplicate" as const }),
  };
  const values = { status, priority, assigneeId, agentId, dueOn, position };
  const events: Array<WorkEvent> = PROPERTIES.flatMap((kind) => {
    const [from, to] = [row[COLUMNS[kind]], values[COLUMNS[kind]]];
    return from === to ? [] : [workEvent.parse({ kind, detail: { from, to } })];
  });
  // Someone who left keeps closed issues. One that opens again needs somebody who is there.
  const isBack = isOpen(status) && !isOpen(row.status);
  if (isBack && assigneeId !== null && !(await records.member(assigneeId))) {
    values.assigneeId = null;
    events.push({ kind: "assignee_left", detail: { userId: assigneeId } });
  }
  if (wished.labelIds) {
    const labels = await records.labels.all();
    const without = (ids: Array<string>, others: Array<string>) =>
      labels.filter(({ id }) => ids.includes(id) && !others.includes(id));
    for (const [changed, added] of [
      [without(row.labelIds, labelIds), false],
      [without(labelIds, row.labelIds), true],
    ] as const) {
      events.push(
        ...changed.map((label) => ({ kind: "label" as const, detail: { label, added } })),
      );
    }
  }
  const isPlaced = [wished.assignment, wished.dealId, wished.companyId].some(
    (value) => value !== undefined,
  );
  const place = isPlaced
    ? await plannedPlace(records, row, { assignment, dealId }, wished.companyId)
    : null;
  events.push(...(place?.events ?? []));
  if (parent !== row.parent) {
    events.push(
      ...relationEvent("parent", row.parent, false),
      ...relationEvent("parent", parent, true),
    );
  }
  // An issue that is no duplicate any more loses its original. That closes no loop.
  if (status !== row.status && !(isNewRelation && isOriginal)) {
    events.push(...relationEvent("duplicate_of", originalOf(row), false));
  }
  if (isNewRelation) {
    events.push({ kind: "relation", detail: relation });
  }
  const text = title === row.title && body === row.body ? null : { title, body };
  const isMoved = events.length > 0 || position !== row.position;
  return {
    row,
    values: { ...values, ...place?.values },
    events,
    text,
    isMoved,
    isChange: isMoved || text !== null,
  };
}
type PlannedChange = Awaited<ReturnType<typeof plannedChange>>;

/**
 * Adds a change to the activity. An assignment and closing are news, and whoever is assigned follows
 * the issue from then on. Needs the lock of the issue.
 */
async function recordChange(
  { issues, comments }: WorkspaceRecords,
  by: Signer,
  issueId: string,
  event: WorkEvent,
) {
  const assigneeId = event.kind === "assignee" ? event.detail.to : null;
  const isClosed = event.kind === "status" && isOpen(event.detail.from) && !isOpen(event.detail.to);
  if (assigneeId === null && !isClosed) {
    await issues.record(by, issueId, event);
    return;
  }
  const position = await comments.nextNews(issueId);
  await issues.record(by, issueId, event, position);
  if (assigneeId !== null) {
    await comments.follow(issueId, [assigneeId], position - 1);
  }
}

/** The values and their lines in the activity are saved together or not at all. */
export async function savePlannedChange(
  records: WorkspaceRecords,
  by: Signer,
  { row, values, events, text, isMoved }: PlannedChange,
) {
  const { issues, labels } = records;
  if (isMoved) {
    // Also when only a label changes, so that every list hears of it.
    await issues.change(row.id, values);
  }
  for (const event of events) {
    if (event.kind === "relation") {
      const { side, number, added } = event.detail;
      await saveRelation(records, by, relationAt(row.number, side, number), added);
      continue;
    }
    if (event.kind === "label") {
      const { label, added } = event.detail;
      await (added ? labels.putOn(row.id, label.id) : labels.takeOff(row.id, label.id));
    }
    await recordChange(records, by, row.id, event);
  }
  if (text) {
    const { next, replaces } = nextRevision(row, by);
    await issues.addRevision(by, { issueId: row.id, ...next, ...text });
    if (replaces !== null) {
      await issues.deleteRevision(row.id, replaces);
    }
  }
}

async function checkRelation(
  records: WorkspaceRecords,
  number: number,
  { side, number: other }: RelationChange,
) {
  if (await closesLoop(records, number, side, other)) {
    throw new Problem("issue_loop");
  }
  await checkOther(records, other);
}

/**
 * For a person, who changes what they saw. `wishedOf` gets the issue as it is now and throws when
 * someone else was faster. Needs the shared lock on the workspace, and for a new parent or relation
 * the workspace alone.
 */
async function changeAsSeen(
  entry: Entry,
  actor: Actor,
  number: number,
  wishedOf: (row: IssueRow) => Wished | Promise<Wished>,
): Promise<PlannedChange> {
  const { records } = entry;
  await records.issues.lock(number);
  const row = await liveIssue(entry, number);
  const wished = await wishedOf(row);
  if (wished.labelIds) {
    await checkLabels(records, wished.labelIds);
  }
  const plan = await plannedChange(records, row, wished);
  if (plan.events.some(({ kind }) => kind === "assignee") && wished.assigneeId) {
    await checkAssignee(records, wished.assigneeId);
  }
  if (plan.events.some(({ kind }) => kind === "agent") && wished.agentId) {
    await checkAgent(entry, wished.agentId);
  }
  for (const event of plan.events) {
    if (event.kind === "relation" && event.detail.added) {
      await checkRelation(records, number, event.detail);
    }
  }
  await savePlannedChange(records, byPerson(actor), plan);
  return plan;
}

export const saveIssueText = (
  { database }: Runtime,
  actor: Actor,
  { workspaceId, number }: Target,
  { title, body, baseRevision }: SavePageInput,
): Promise<Issue> =>
  enter(database, { userId: actor.id, workspaceId, lock: "shared" }, async (entry) => {
    await changeAsSeen(entry, actor, number, (row) => {
      const isSaved = row.title === title && row.body === body;
      if (!isSaved && row.revision !== baseRevision) {
        throw new Problem("changed_elsewhere");
      }
      return { title, body };
    });
    return describeNow(entry, number);
  });

const NOT_BEGUN: ReadonlySet<IssueRow["status"]> = new Set(["backlog", "todo"]);

/**
 * What a person wants, unless the property has neither the value they saw nor the new one. `isGiven` says
 * whether the issue has the customer of its project or its deal.
 */
function wishedBy(change: ReturnType<typeof partOf>, row: IssueRow, isGiven: boolean): Wished {
  if (!change) {
    return {};
  }
  if (change.property === "relation") {
    const { side, other, added, status } = change;
    const original = originalOf(row);
    const isTaken = original !== null || (row.status !== status && row.status !== "duplicate");
    if (side === "duplicate_of" && added && original !== other && isTaken) {
      throw new Problem("changed_elsewhere");
    }
    return { relation: { side, number: other, added } };
  }
  if (change.property === "project") {
    const { from, to } = change;
    if (isSameAssignment(row.assignment, from)) {
      return { assignment: to };
    }
    if (!isSameAssignment(from, to) && !isSameAssignment(row.assignment, to)) {
      throw new Problem("changed_elsewhere");
    }
    return {};
  }
  if (change.from === change.to) {
    return {};
  }
  if (change.property === "label") {
    const { from, to } = change;
    const { labelIds } = row;
    const isOn = to === null || labelIds.includes(to);
    if (from !== null && !labelIds.includes(from) && !isOn) {
      throw new Problem("changed_elsewhere");
    }
    // Puts one in the place of the other and leaves all others alone.
    return { labelIds: [...labelIds.filter((id) => id !== from), ...(isOn ? [] : [to])] };
  }
  if (change.property === "customer" && isGiven) {
    // The project or the deal decides, whatever the person saw.
    return { companyId: change.to };
  }
  const { property, from, to } = change;
  const column = COLUMNS[property];
  if (row[column] !== to && row[column] !== from) {
    throw new Problem("changed_elsewhere");
  }
  // It begins at once, so an issue that nobody works on yet is in progress.
  const begins =
    property === "agent" && to !== null && to !== row.agentId && NOT_BEGUN.has(row.status);
  return { [column]: to, ...(begins && { status: "in_progress" }) };
}

/** Needs the shared lock on the workspace. An agent that is chosen still has to be told. */
export const changeProperty = (
  entry: Entry,
  actor: Actor,
  number: number,
  input: ChangeIssueInput,
) =>
  changeAsSeen(entry, actor, number, async (row) => {
    const change = partOf(input);
    const { records } = entry;
    const isGiven =
      change?.property === "customer" &&
      givenCustomerOf(
        row,
        await placesAmong(records, await records.projects.choices(), [row.dealId]),
      ) !== null;
    return {
      ...wishedBy(change, row, isGiven),
      // The last one to choose a place wins.
      ...(input.property === "position" && { position: input.to }),
    };
  });

/** Doing either twice changes nothing the second time. */
export async function setIssueTrashed(
  { issues }: WorkspaceRecords,
  by: Signer,
  number: number,
  isTrashed: boolean,
) {
  await issues.lock(number);
  const row = await issues.find({ number });
  if (!row) {
    throw new Problem("not_found");
  }
  if ((row.trashedAt !== null) !== isTrashed) {
    await issues.setTrashedAt(row.id, isTrashed ? new Date() : null);
    await issues.record(by, row.id, {
      kind: isTrashed ? "trashed" : "restored",
      detail: {},
    });
  }
}

export function trashIssue(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, number }: Target,
): Promise<null> {
  return enter(database, { userId: actor.id, workspaceId, lock: "shared" }, async ({ records }) => {
    await setIssueTrashed(records, byPerson(actor), number, true);
    return null;
  });
}

export function restoreIssue(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, number }: Target,
): Promise<Issue> {
  return enter(database, { userId: actor.id, workspaceId, lock: "shared" }, async (entry) => {
    await setIssueTrashed(entry.records, byPerson(actor), number, false);
    return describeNow(entry, number);
  });
}

export function listTrashedIssues(
  { database }: Runtime,
  actor: Actor,
  workspaceId: string,
): Promise<Array<TrashedIssue>> {
  return enter(database, { userId: actor.id, workspaceId }, async ({ records }) =>
    (await records.issues.trashed()).map(({ trashedAt, ...issue }) => ({
      ...issue,
      daysLeft: daysLeft(trashedAt),
    })),
  );
}
