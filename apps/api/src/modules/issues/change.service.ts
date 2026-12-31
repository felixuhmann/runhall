import { givenCustomerOf, isOpen, partOf } from "@company/shared";
import type { ChangeIssueInput, Issue, SavePageInput } from "@company/shared";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { byPerson } from "../../database/actors.ts";
import type { Signer } from "../../database/actors.ts";
import { enter } from "../../database/gate.ts";
import type { Entry } from "../../database/gate.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { Problem } from "../../platform/problem.ts";
import { checkAgent } from "../agents/agents.service.ts";
import { nextRevision } from "../pages/pages.rules.ts";
import type { WorkEvent } from "./activity.schemas.ts";
import { opensAgain, plannedValues, statusAfter, wishedBy } from "./change.rules.ts";
import type { Wished } from "./change.rules.ts";
import type { IssueRow, Target } from "./issues.service.ts";
import {
  checkAssignee,
  checkLabels,
  describeNow,
  liveIssue,
  placeFacts,
  placesAmong,
} from "./issues.service.ts";
import type { PlaceFacts } from "./place.rules.ts";
import { relationAt } from "./relations.rules.ts";
import { checkRelation, saveRelation } from "./relations.service.ts";

/**
 * What it takes to give an issue these values. It writes nothing, and what is so already is no
 * change. Needs the lock of the issue and its row as it is under that lock, so of two changes the
 * second sees the first. A new assignee has to be a member, and a new label has to exist. A new
 * parent or relation also needs what `closesLoop` needs, and an issue has one original at most.
 * `known` are the facts of its place now and of the wished one, from a caller that has them.
 */
export async function plannedChange(
  records: WorkspaceRecords,
  row: IssueRow,
  wished: Wished,
  known: PlaceFacts | null = null,
) {
  const { relation, labelIds, assignment, dealId, companyId } = wished;
  const { assigneeId } = { ...row, ...wished };
  const isPlaced = [assignment, dealId, companyId].some((value) => value !== undefined);
  const candidates = [row, { ...row, ...wished }];
  const facts = {
    isRelated:
      relation !== undefined &&
      (await records.relations.isRelated(relationAt(row.number, relation.side, relation.number))),
    isMember:
      assigneeId === null ||
      !opensAgain(row.status, statusAfter(row, wished)) ||
      (await records.members.find(assigneeId)) !== null,
    labels: labelIds ? await records.labels.all() : [],
    place: isPlaced
      ? (known ?? (await placeFacts(records, await records.projects.choices(), candidates)))
      : null,
  };
  return { row, ...plannedValues(row, wished, facts) };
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
    const { next, replaces } = nextRevision(row, by, new Date());
    await issues.addRevision(by, { issueId: row.id, ...next, ...text });
    if (replaces !== null) {
      await issues.deleteRevision(row.id, replaces);
    }
  }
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

/** Needs the shared lock on the workspace. An agent that is chosen still has to be told. */
export const changeProperty = (
  entry: Entry,
  actor: Actor,
  number: number,
  input: ChangeIssueInput,
) =>
  changeAsSeen(entry, actor, number, async (row) => {
    const change = partOf(input);
    const isGiven =
      change?.property === "customer" &&
      givenCustomerOf(
        row,
        await placesAmong(entry.records, await entry.records.projects.choices(), [row]),
      ) !== null;
    return {
      ...(change && wishedBy(change, row, isGiven)),
      // The last one to choose a place wins.
      ...(input.property === "position" && { position: input.to }),
    };
  });
