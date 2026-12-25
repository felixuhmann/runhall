import type { Me, Role, Workspace, WorkspaceKind, WorkspaceSummary } from "@company/shared";
import { roleOf } from "../domain/access.ts";
import { HOME_PAGE } from "../domain/page.ts";
import { enter } from "./gate.ts";
import type { Entry } from "./gate.ts";
import { Problem } from "./problem.ts";
import type { Actor, Runtime } from "./runtime.ts";

export function summarize(
  workspace: { id: string; name: string; kind: WorkspaceKind },
  role: Role,
): WorkspaceSummary {
  return { id: workspace.id, name: workspace.name, kind: workspace.kind, role };
}

export async function describe({ records, workspace, role }: Entry): Promise<Workspace> {
  const edit = await records.lastEdit();
  return {
    ...summarize(workspace, role),
    timeZone: workspace.timeZone,
    owner: { userId: workspace.ownerId, name: workspace.owner.user.name },
    lastEdit: edit && { by: edit.actor.name, at: edit.createdAt.toISOString() },
  };
}

export async function me({ database }: Runtime, actor: Actor): Promise<Me> {
  const [memberships, installation] = await Promise.all([
    database.membershipsOf(actor.id),
    database.installation(),
  ]);
  return {
    user: { id: actor.id, name: actor.name, email: actor.email },
    workspaces: memberships.map((membership) =>
      summarize(membership.workspace, roleOf(membership.workspace, membership)),
    ),
    installation:
      installation?.adminId === actor.id ? { openSignUps: installation.openSignUps } : null,
  };
}

export function createWorkspace(
  { database }: Runtime,
  actor: Actor,
  workspaceId: string,
  input: { name: string; kind: WorkspaceKind; timeZone: string },
): Promise<Workspace> {
  return database.inWorkspace({ userId: actor.id, workspaceId }, async (records) => {
    if (await records.create(actor.id, input)) {
      await records.addMember(actor.id, "admin");
      await records.pages.create(actor.id, {
        id: workspaceId,
        creationKey: null,
        parentId: null,
        ...HOME_PAGE,
      });
      await records.record(actor.id, { kind: "workspace.created", detail: input });
    }
    const workspace = await records.workspace();
    if (workspace?.ownerId !== actor.id) {
      throw new Problem("not_found");
    }
    const { name, kind, timeZone } = workspace;
    if (name !== input.name || kind !== input.kind || timeZone !== input.timeZone) {
      throw new Problem("already_created");
    }
    return describe({ records, workspace, role: "owner" });
  });
}

export function readWorkspace(
  { database }: Runtime,
  actor: Actor,
  workspaceId: string,
): Promise<Workspace> {
  return enter(database, { userId: actor.id, workspaceId }, describe);
}

export function editWorkspace(
  { database }: Runtime,
  actor: Actor,
  workspaceId: string,
  input: { name: string; timeZone: string },
): Promise<Workspace> {
  return enter(
    database,
    { userId: actor.id, workspaceId, action: "workspace.edit", lock: true },
    async (entry) => {
      await entry.records.edit(input);
      await entry.records.record(actor.id, { kind: "workspace.edited", detail: input });
      return describe({ ...entry, workspace: { ...entry.workspace, ...input } });
    },
  );
}
