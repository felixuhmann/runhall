import { isOpen, isSameAssignment } from "@company/shared";
import type {
  CreateIssueInput,
  IssueStatus,
  IssueSummary,
  Label,
  PageTextInput,
  RelationSide,
  partOf,
} from "@company/shared";
import { Problem } from "../../platform/problem.ts";
import { workEvent } from "./activity.schemas.ts";
import type { RelationChange, WorkEvent } from "./activity.schemas.ts";
import { changedPlace } from "./place.rules.ts";
import type { PlaceFacts } from "./place.rules.ts";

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

/** An issue as it is before a change. */
export type IssueNow = Omit<IssueSummary, "id" | "number" | "assignee"> &
  Pick<PageTextInput, "body"> & { assigneeId: string | null };

export type Wished = Partial<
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
    Pick<IssueNow, "agentId" | "position"> & {
      relation: RelationChange & { side: RelationSide };
    }
>;

/** What only the database knows about a change. */
export interface ChangeFacts {
  /** Whether the wished relation is there now. */
  isRelated: boolean;
  /** Whether the assignee is still a member. It only counts for an issue that opens again. */
  isMember: boolean;
  /** All of the workspace. Only for a change of the labels. */
  labels: Array<Label>;
  /** Null when the change names no project, deal or customer. */
  place: PlaceFacts | null;
}

export const originalOf = ({ pointsTo }: Pick<IssueNow, "pointsTo">) =>
  pointsTo.find(({ kind }) => kind === "duplicate")?.number ?? null;

/** “Duplicate of” sets the status too, whatever else is wished. */
export const statusAfter = (
  row: Pick<IssueNow, "status">,
  { status, relation }: Pick<Wished, "status" | "relation">,
): IssueStatus =>
  relation?.side === "duplicate_of" && relation.added ? "duplicate" : (status ?? row.status);

export const opensAgain = (from: IssueStatus, to: IssueStatus) => isOpen(to) && !isOpen(from);

const relationEvent = (
  side: "parent" | "duplicate_of",
  number: number | null,
  added: boolean,
): Array<WorkEvent> =>
  number === null ? [] : [{ kind: "relation", detail: { side, number, added } }];

function labelEvents(from: Array<string>, to: Array<string>, labels: Array<Label>) {
  const without = (ids: Array<string>, others: Array<string>, added: boolean): Array<WorkEvent> =>
    labels.flatMap((label) =>
      ids.includes(label.id) && !others.includes(label.id)
        ? [{ kind: "label" as const, detail: { label, added } }]
        : [],
    );
  return [...without(from, to, false), ...without(to, from, true)];
}

/** The relations that a change adds and takes away, its new parent first. */
function relationEvents(
  row: IssueNow,
  { status, parent }: Pick<IssueNow, "status" | "parent">,
  relation: Wished["relation"] | null,
) {
  const events: Array<WorkEvent> = [];
  if (parent !== row.parent) {
    events.push(
      ...relationEvent("parent", row.parent, false),
      ...relationEvent("parent", parent, true),
    );
  }
  // An issue that is no duplicate any more loses its original. That closes no loop.
  if (status !== row.status && relation?.side !== "duplicate_of") {
    events.push(...relationEvent("duplicate_of", originalOf(row), false));
  }
  if (relation) {
    events.push({ kind: "relation", detail: relation });
  }
  return events;
}

/** What it takes to give an issue these values. What is so already is no change. */
export function plannedValues(row: IssueNow, wished: Wished, facts: ChangeFacts) {
  const { relation } = wished;
  const isNewRelation = relation !== undefined && facts.isRelated !== relation.added;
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
    status: statusAfter(row, wished),
  };
  const values = { status, priority, assigneeId, agentId, dueOn, position };
  const events: Array<WorkEvent> = PROPERTIES.flatMap((kind) => {
    const [from, to] = [row[COLUMNS[kind]], values[COLUMNS[kind]]];
    return from === to ? [] : [workEvent.parse({ kind, detail: { from, to } })];
  });
  // Someone who left keeps closed issues. One that opens again needs somebody who is there.
  if (opensAgain(row.status, status) && assigneeId !== null && !facts.isMember) {
    values.assigneeId = null;
    events.push({ kind: "assignee_left", detail: { userId: assigneeId } });
  }
  events.push(...labelEvents(row.labelIds, labelIds, facts.labels));
  const place =
    facts.place && changedPlace(row, { assignment, dealId }, wished.companyId, facts.place);
  events.push(
    ...(place?.events ?? []),
    ...relationEvents(row, { status, parent }, isNewRelation ? relation : null),
  );
  const text = title === row.title && body === row.body ? null : { title, body };
  const isMoved = events.length > 0 || position !== row.position;
  return {
    values: { ...values, ...place?.values },
    events,
    text,
    isMoved,
    isChange: isMoved || text !== null,
  };
}

type Part = NonNullable<ReturnType<typeof partOf>>;
type PartOf<Property extends Part["property"]> = Extract<Part, { property: Property }>;

function wishedRelation(change: PartOf<"relation">, row: IssueNow): Wished {
  const { side, other, added, status } = change;
  const original = originalOf(row);
  const isTaken = original !== null || (row.status !== status && row.status !== "duplicate");
  if (side === "duplicate_of" && added && original !== other && isTaken) {
    throw new Problem("changed_elsewhere");
  }
  return { relation: { side, number: other, added } };
}

function wishedProject({ from, to }: PartOf<"project">, row: IssueNow): Wished {
  if (isSameAssignment(row.assignment, from)) {
    return { assignment: to };
  }
  if (!isSameAssignment(from, to) && !isSameAssignment(row.assignment, to)) {
    throw new Problem("changed_elsewhere");
  }
  return {};
}

/** Puts one in the place of the other and leaves all others alone. */
function wishedLabels({ from, to }: PartOf<"label">, { labelIds }: IssueNow): Wished {
  const isOn = to === null || labelIds.includes(to);
  if (from !== null && !labelIds.includes(from) && !isOn) {
    throw new Problem("changed_elsewhere");
  }
  return { labelIds: [...labelIds.filter((id) => id !== from), ...(isOn ? [] : [to])] };
}

const NOT_BEGUN: ReadonlySet<IssueStatus> = new Set(["backlog", "todo"]);

/**
 * What a person wants, unless the property has neither the value they saw nor the new one. `isGiven`
 * says whether the issue has the customer of its project or its deal.
 */
export function wishedBy(change: Part, row: IssueNow, isGiven: boolean): Wished {
  if (change.property === "relation") {
    return wishedRelation(change, row);
  }
  if (change.property === "project") {
    return wishedProject(change, row);
  }
  if (change.from === change.to) {
    return {};
  }
  if (change.property === "label") {
    return wishedLabels(change, row);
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
