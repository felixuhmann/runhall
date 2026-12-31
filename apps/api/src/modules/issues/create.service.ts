import type { CreateIssueInput, Issue } from "@company/shared";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { byPerson } from "../../database/actors.ts";
import type { Signer } from "../../database/actors.ts";
import { enter } from "../../database/gate.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { Problem } from "../../platform/problem.ts";
import { recordChange } from "./change.service.ts";
import {
  checkAssignee,
  checkLabels,
  describeIssue,
  describeNow,
  placeFacts,
} from "./issues.service.ts";
import { customerOfNew } from "./place.rules.ts";
import { relationAt } from "./relations.rules.ts";
import { saveRelation, checkOther } from "./relations.service.ts";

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
    const companyId = customerOfNew(input, await placeFacts(entry.records, projects, [input]));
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
