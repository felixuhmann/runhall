import type { IssueSide } from "@company/shared";
import type { Signer } from "../../database/actors.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { Problem } from "../../platform/problem.ts";
import type { RelationChange } from "./activity.schemas.ts";
import { relationAt, sideAt } from "./relations.rules.ts";
import type { Relation } from "./relations.rules.ts";

/** The other issue of a relation has to be there, and not in Trash. */
export async function checkOther({ issues }: WorkspaceRecords, number: number) {
  const other = await issues.find({ number });
  if (!other || other.trashedAt) {
    throw new Problem("invalid");
  }
}

/** Adds or removes a relation and says so on both issues, except on one that is about to be purged. */
export async function saveRelation(
  { issues, relations, workEvents }: WorkspaceRecords,
  by: Signer,
  relation: Relation,
  added: boolean,
) {
  await (added ? relations.relate(relation) : relations.unrelate(relation));
  const { source, target } = relation;
  for (const [number, other] of [
    [source, target],
    [target, source],
  ] as const) {
    const id = await issues.idOf(number);
    if (id) {
      const detail = { side: sideAt(number, relation), number: other, added };
      await workEvents.record(by, id, { kind: "relation", detail });
      if (number === source) {
        await issues.touch([id]);
      }
    }
  }
}

/**
 * Whether a new relation would lead an issue back to itself. Needs the workspace alone: two changes
 * that each look fine can close a loop together, also when they have no issue in common.
 */
export function closesLoop(
  { relations }: WorkspaceRecords,
  number: number,
  side: IssueSide,
  other: number,
) {
  const { source, kind, target } = relationAt(number, side, other);
  return relations.leads(kind, target, source);
}

export async function checkRelation(
  records: WorkspaceRecords,
  number: number,
  { side, number: other }: RelationChange,
) {
  if (await closesLoop(records, number, side, other)) {
    throw new Problem("issue_loop");
  }
  await checkOther(records, other);
}
