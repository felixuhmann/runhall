import type { Agent, SetAgentRolesInput } from "@company/shared";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { enter } from "../../database/gate.ts";
import { Problem } from "../../platform/problem.ts";
import { stopTree } from "../runs/stop.service.ts";
import { distinct, rolesOf, sameRoles } from "./agents.rules.ts";
import { checkRoles, editable, existing, toAgent } from "./agents.service.ts";
import type { Target } from "./agents.service.ts";

/** Takes the lock alone, so that nobody leaves in between and no two people share at once. */
export function shareAgent(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, agentId }: Target,
  userIds: Array<string>,
): Promise<Agent> {
  return enter(database, { userId: actor.id, workspaceId, lock: true }, async (entry) => {
    const { records } = entry;
    const row = await editable(entry, agentId);
    const members = new Set((await records.members.list()).map(({ userId }) => userId));
    if (
      row.kind !== "private" ||
      !userIds.every((userId) => members.has(userId)) ||
      userIds.includes(actor.id) ||
      userIds.includes(row.createdBy)
    ) {
      throw new Problem("invalid");
    }
    const { count } = await records.agents.share(agentId, row.newest.number, userIds);
    if (count > 0) {
      await records.workspaces.record(actor.id, {
        kind: "agent.shared",
        detail: { agentId, userIds },
      });
    }
    return toAgent(entry, await existing(entry, agentId), actor);
  });
}

/**
 * Takes the lock alone, so that this teammate begins nothing new in between. Their work stops first,
 * because without the share nobody can see it any more.
 */
export function stopSharingAgent(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, agentId }: Target,
  userId: string,
): Promise<Agent> {
  return enter(database, { userId: actor.id, workspaceId, lock: true }, async (entry) => {
    const { records } = entry;
    const row = await editable(entry, agentId);
    if (row.shares.some((share) => share.userId === userId)) {
      const open = await records.actingAs(userId, () => records.runs.openWith(agentId));
      for (const { conversationId } of open) {
        await stopTree(records, conversationId);
      }
      await records.actingAs(userId, async () => {
        await records.computers.remove({ agentId, userId });
        await records.connections.removeOf(userId, agentId);
        await records.routines.removeOf(userId, agentId);
      });
      await records.agents.unshare(agentId, userId);
      await records.workspaces.record(actor.id, {
        kind: "agent.unshared",
        detail: { agentId, userIds: [userId] },
      });
    }
    return toAgent(entry, await existing(entry, agentId), actor);
  });
}

/**
 * Takes the lock alone, because a new role ends the access of people who lack it, and nobody
 * begins a thread in between. Whoever may edit a public agent gives it any role. They cannot give up
 * every way to see it, as when creating one. Saving names the roles the person saw, so that the
 * choice of another editor is never replaced unseen.
 */
export function setAgentRoles(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, agentId }: Target,
  { base, ...roles }: SetAgentRolesInput,
): Promise<Agent> {
  return enter(database, { userId: actor.id, workspaceId, lock: true }, async (entry) => {
    const { records } = entry;
    const row = await editable(entry, agentId);
    if (row.kind !== "public") {
      throw new Problem("invalid");
    }
    const wanted = distinct(roles);
    const held = rolesOf(row);
    if (sameRoles(held, wanted)) {
      return toAgent(entry, row, actor);
    }
    if (!sameRoles(held, distinct(base))) {
      throw new Problem("changed_elsewhere");
    }
    await checkRoles(entry, wanted);
    await records.agents.setRoles(agentId, wanted);
    await records.workspaces.record(actor.id, {
      kind: "agent.roles_changed",
      detail: { agentId, ...wanted },
    });
    const changed = await records.agents.find(agentId);
    if (!changed) {
      throw new Problem("invalid");
    }
    return toAgent(entry, changed, actor);
  });
}
