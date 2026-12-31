import type { CreateLabelInput, Label } from "@company/shared";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { enter } from "../../database/gate.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { Problem } from "../../platform/problem.ts";

interface Target {
  workspaceId: string;
  labelId: string;
}

export function listLabels(
  { database }: Runtime,
  actor: Actor,
  workspaceId: string,
): Promise<Array<Label>> {
  return enter(database, { userId: actor.id, workspaceId }, ({ records }) => records.labels.all());
}

/** With the same ID or name there is one already, and it stays as it is. */
export const addLabel = ({ labels }: WorkspaceRecords, { id, name }: CreateLabelInput) =>
  labels.create(id, name);

export function createLabel(
  { database }: Runtime,
  actor: Actor,
  workspaceId: string,
  input: CreateLabelInput,
): Promise<Label> {
  return enter(database, { userId: actor.id, workspaceId, lock: "shared" }, ({ records }) =>
    addLabel(records, input),
  );
}

/** Whoever changes an issue shares the workspace. So with it alone, no change is halfway through. */
const alone = (actor: Actor, workspaceId: string) =>
  ({ userId: actor.id, workspaceId, lock: true }) as const;

export function renameLabel(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, labelId: id }: Target,
  name: string,
): Promise<Label> {
  return enter(database, alone(actor, workspaceId), async ({ records: { labels } }) => {
    if (await labels.isTaken(id, name)) {
      throw new Problem("label_exists");
    }
    if (!(await labels.rename(id, name))) {
      throw new Problem("not_found");
    }
    return { id, name };
  });
}

/** Deleting it twice changes nothing the second time. */
export function deleteLabel(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, labelId }: Target,
): Promise<null> {
  return enter(database, alone(actor, workspaceId), async ({ records: { labels, issues } }) => {
    const label = (await labels.all()).find(({ id }) => id === labelId);
    if (label) {
      await issues.touch(await labels.recordRemoval(label));
      await labels.remove(labelId);
    }
    return null;
  });
}
