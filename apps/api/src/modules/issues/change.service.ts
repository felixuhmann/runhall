import { givenCustomerOf, isOpen, isSameAssignment, partOf } from "@company/shared";
import type {
  ChangeIssueInput,
  CreateIssueInput,
  Issue,
  PageTextInput,
  SavePageInput,
  RelationSide,
} from "@company/shared";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { byPerson } from "../../database/actors.ts";
import type { Signer } from "../../database/actors.ts";
import { enter } from "../../database/gate.ts";
import type { Entry } from "../../database/gate.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { Problem } from "../../platform/problem.ts";
import { checkAgent } from "../agents/agents.service.ts";
import { chosenCustomer } from "../customers/customers.service.ts";
import { nextRevision } from "../pages/pages.rules.ts";
import { relationAt, workEvent } from "./activity.rules.ts";
import type { RelationChange, WorkEvent } from "./activity.rules.ts";
import { COLUMNS } from "./issues.rules.ts";
import type { IssueRow, Target } from "./issues.service.ts";
import {
  placesAmong,
  placementOf,
  clashNow,
  customerNow,
  originalOf,
  saveRelation,
  closesLoop,
  checkOther,
  liveIssue,
  checkLabels,
  checkAssignee,
  describeNow,
} from "./issues.service.ts";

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

const relationEvent = (
  side: "parent" | "duplicate_of",
  number: number | null,
  added: boolean,
): Array<WorkEvent> =>
  number === null ? [] : [{ kind: "relation", detail: { side, number, added } }];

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
    (await records.relations.isRelated(relationAt(row.number, relation.side, relation.number))) !==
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
  if (isBack && assigneeId !== null && !(await records.members.find(assigneeId))) {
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
export async function recordChange(
  { workEvents, comments }: WorkspaceRecords,
  by: Signer,
  issueId: string,
  event: WorkEvent,
) {
  const assigneeId = event.kind === "assignee" ? event.detail.to : null;
  const isClosed = event.kind === "status" && isOpen(event.detail.from) && !isOpen(event.detail.to);
  if (assigneeId === null && !isClosed) {
    await workEvents.record(by, issueId, event);
    return;
  }
  const position = await comments.nextNews(issueId);
  await workEvents.record(by, issueId, event, position);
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
