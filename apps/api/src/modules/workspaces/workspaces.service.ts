import { randomUUID } from "node:crypto";
import { FIRST_STAGES, currency } from "@company/shared";
import type { Me, Role, Workspace, WorkspaceSummary } from "@company/shared";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { nameOf } from "../../database/actors.ts";
import { enter } from "../../database/gate.ts";
import type { Entry } from "../../database/gate.ts";
import { Problem } from "../../platform/problem.ts";
import { prefixFor } from "../issues/issues.rules.ts";
import { HOME_PAGE } from "../pages/pages.rules.ts";
import { roleOf } from "./workspaces.rules.ts";

export function summarize(workspace: { id: string; name: string }, role: Role): WorkspaceSummary {
  return { id: workspace.id, name: workspace.name, role };
}

export async function describe({ records, workspace, role }: Entry): Promise<Workspace> {
  const edit = await records.workspaces.lastEdit();
  return {
    ...summarize(workspace, role),
    timeZone: workspace.timeZone,
    issuePrefix: workspace.issuePrefix,
    currency: currency.parse(workspace.currency),
    owner: { userId: workspace.ownerId, name: workspace.owner.user.name },
    lastEdit: edit && { by: nameOf(edit.actor), at: edit.createdAt.toISOString() },
  };
}

export async function me({ database }: Runtime, actor: Actor): Promise<Me> {
  const [memberships, installation] = await Promise.all([
    database.memberships.of(actor.id),
    database.installation.find(),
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
  input: { name: string; timeZone: string },
): Promise<Workspace> {
  return database.inWorkspace({ userId: actor.id, workspaceId }, async (records) => {
    if (
      await records.workspaces.create(actor.id, { ...input, issuePrefix: prefixFor(input.name) })
    ) {
      await records.members.add(actor.id, "admin");
      await records.pages.create(
        { id: actor.id, runId: null },
        {
          id: workspaceId,
          parentId: null,
          ...HOME_PAGE,
        },
      );
      for (const stage of FIRST_STAGES) {
        await records.stages.add({ id: randomUUID(), name: stage });
      }
      await records.workspaces.record(actor.id, { kind: "workspace.created", detail: input });
    }
    const workspace = await records.workspaces.find();
    if (workspace?.ownerId !== actor.id) {
      throw new Problem("not_found");
    }
    const { name, timeZone } = workspace;
    if (name !== input.name || timeZone !== input.timeZone) {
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
  input: { name: string; timeZone: string; issuePrefix: string },
): Promise<Workspace> {
  return enter(
    database,
    { userId: actor.id, workspaceId, action: "workspace.edit", lock: true },
    async (entry) => {
      await entry.records.workspaces.edit(input);
      await entry.records.workspaces.record(actor.id, { kind: "workspace.edited", detail: input });
      return describe({ ...entry, workspace: { ...entry.workspace, ...input } });
    },
  );
}

export function deleteWorkspace(
  { database }: Runtime,
  actor: Actor,
  workspaceId: string,
): Promise<null> {
  return enter(
    database,
    { userId: actor.id, workspaceId, action: "workspace.delete", lock: true },
    async ({ records }) => {
      await records.workspaces.remove();
      return null;
    },
  );
}
