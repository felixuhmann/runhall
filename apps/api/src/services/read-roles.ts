import type { ReadRole, SaveReadRoleInput } from "@company/shared";
import { enter } from "./gate.ts";
import { Problem } from "./problem.ts";
import type { Actor, Runtime } from "./runtime.ts";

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
    const members = new Set((await records.members()).map(({ userId }) => userId));
    if (!input.memberIds.every((userId) => members.has(userId))) {
      throw new Problem("invalid");
    }
    const isTaken = (await records.readRoles.all()).some(
      (role) => role.id !== id && role.name.toLowerCase() === input.name.toLowerCase(),
    );
    if (isTaken) {
      throw new Problem("role_exists");
    }
    const role = { id, name: input.name, memberIds: [...new Set(input.memberIds)] };
    await records.readRoles.save(role);
    const { name, memberIds } = role;
    await records.record(actor.id, { kind: "role.saved", detail: { roleId: id, name, memberIds } });
    return role;
  });
}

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
    await records.readRoles.remove(roleId);
    await records.record(actor.id, { kind: "role.deleted", detail: { roleId, name: role.name } });
    return null;
  });
}
