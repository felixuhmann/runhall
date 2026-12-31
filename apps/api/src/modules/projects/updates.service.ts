import type { PostUpdateInput, WorkUpdate } from "@company/shared";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { byPerson } from "../../database/actors.ts";
import type { Signer } from "../../database/actors.ts";
import { enter } from "../../database/gate.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { Problem } from "../../platform/problem.ts";
import type { Target, Named } from "./projects.service.ts";
import { live, recordsOf, alone } from "./projects.service.ts";

export function listUpdates(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, ...target }: Target,
): Promise<Array<WorkUpdate>> {
  return enter(
    database,
    { userId: actor.id, workspaceId, isSnapshot: true },
    async ({ records }) => {
      const { id } = await live(records, target);
      return recordsOf(records, target.kind).updates(id);
    },
  );
}

/**
 * Posts an update once. Of two requests with one ID the second finds the first, because it needs the
 * workspace alone. That is also why the newest update is the last one posted.
 */
export async function addUpdate(
  records: WorkspaceRecords,
  by: Signer,
  { kind, id }: Named,
  update: PostUpdateInput,
) {
  const projects = recordsOf(records, kind);
  const authorId = await projects.authorOfUpdate(id, update.id);
  if (authorId === undefined) {
    await projects.addUpdate(by, id, update);
  } else if (authorId !== by.id) {
    throw new Problem("already_created");
  }
}

export function postUpdate(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, ...target }: Target,
  update: PostUpdateInput,
): Promise<null> {
  return enter(database, alone(actor, workspaceId), async ({ records }) => {
    await live(records, target);
    await addUpdate(records, byPerson(actor), target, update);
    return null;
  });
}
