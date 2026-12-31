import { isDeepStrictEqual } from "node:util";
import type { CreateViewInput, SavedView, UpdateViewInput } from "@company/shared";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { enter } from "../../database/gate.ts";
import { Problem } from "../../platform/problem.ts";

interface Target {
  workspaceId: string;
  viewId: string;
}

/** Each change writes one row in one statement. So it is enough that nobody is removed meanwhile. */
const sharing = (actor: Actor, workspaceId: string) =>
  ({ userId: actor.id, workspaceId, lock: "shared" }) as const;

export function createView(
  { database }: Runtime,
  actor: Actor,
  workspaceId: string,
  input: CreateViewInput,
): Promise<SavedView> {
  return enter(database, sharing(actor, workspaceId), ({ records }) => records.views.create(input));
}

export function renameView(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, viewId }: Target,
  name: string,
): Promise<SavedView> {
  return enter(database, sharing(actor, workspaceId), async ({ records: { views } }) => {
    const view = await views.rename(viewId, name);
    if (!view) {
      throw new Problem("not_found");
    }
    return view;
  });
}

/** What is saved already counts as saved, so that a request whose answer got lost can repeat. */
export function updateView(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, viewId }: Target,
  input: UpdateViewInput,
): Promise<SavedView> {
  return enter(database, sharing(actor, workspaceId), async ({ records: { views } }) => {
    const view = (await views.update(viewId, input)) ?? (await views.find(viewId));
    if (view?.kind !== input.kind) {
      throw new Problem("not_found");
    }
    if (!isDeepStrictEqual(view.settings, input.settings)) {
      throw new Problem("changed_elsewhere");
    }
    return view;
  });
}

/** Deleting it twice changes nothing the second time. */
export function deleteView(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, viewId }: Target,
): Promise<null> {
  return enter(database, sharing(actor, workspaceId), async ({ records }) => {
    await records.views.remove(viewId);
    return null;
  });
}
