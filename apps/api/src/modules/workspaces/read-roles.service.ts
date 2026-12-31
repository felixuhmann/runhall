import type { ReadRole, SaveReadRoleInput } from "@company/shared";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { enter } from "../../database/gate.ts";
import { Problem } from "../../platform/problem.ts";

interface Target {
  workspaceId: string;
  roleId: string;
}

const access = (actor: Actor, workspaceId: string) =>
  ({ userId: actor.id, workspaceId, action: "roles.manage", lock: true }) as const;

export function saveReadRole(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, roleId: id }: Target,
  input: SaveReadRoleInput,
): Promise<ReadRole> {
  return enter(database, access(actor, workspaceId), async ({ records }) => {
    const members = new Set((await records.members.list()).map(({ userId }) => userId));
    if (!input.memberIds.every((userId) => members.has(userId))) {
      throw new Problem("invalid");
    }
    const isTaken = (await records.readRoles.all()).some(
      (role) => role.id !== id && role.name.toLowerCase() === input.name.toLowerCase(),
    );
    if (isTaken) {
      throw new Problem("role_exists");
    }
    const { name, unrestricted } = input;
    const role = { id, name, unrestricted, memberIds: [...new Set(input.memberIds)] };
    await records.readRoles.save(role);
    await records.workspaces.record(actor.id, {
      kind: "role.saved",
      detail: { roleId: id, name, unrestricted, memberIds: role.memberIds },
    });
    return role;
  });
}

/**
 * An agent that lost its only role would be open to everyone, with its threads. So the role stays
 * until every agent has let go of it. The lock keeps an agent from taking it in between.
 */
export function deleteReadRole(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, roleId }: Target,
): Promise<null> {
  return enter(database, access(actor, workspaceId), async ({ records }) => {
    const role = (await records.readRoles.all()).find(({ id }) => id === roleId);
    if (!role) {
      throw new Problem("not_found");
    }
    const agents = await records.readRoles.agentsWith(roleId);
    if (agents.length > 0) {
      throw new Problem("role_held", { agents });
    }
    await records.readRoles.remove(roleId);
    await records.workspaces.record(actor.id, {
      kind: "role.deleted",
      detail: { roleId, name: role.name },
    });
    return null;
  });
}
