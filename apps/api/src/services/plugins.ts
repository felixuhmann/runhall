import { can, chosenTools } from "@company/shared";
import type { Plugin } from "@company/shared";
import { ALONE } from "../repositories/skill-records.ts";
import { enter } from "./gate.ts";
import { Problem } from "./problem.ts";
import type { Actor, Runtime } from "./runtime.ts";
import { archive, held, named } from "./skills.ts";

export function listPlugins(
  { database }: Runtime,
  { id: userId }: Actor,
  workspaceId: string,
): Promise<Array<Plugin>> {
  return enter(database, { userId, workspaceId, lock: "shared" }, async ({ records }) => {
    const agents = await records.agents.all();
    return (await records.plugins.all()).map(({ id, name, source, servers, skills, ...row }) => {
      const parts = new Set([
        ...servers.map((server) => server.id),
        ...skills.filter(({ archivedAt }) => !archivedAt).map((skill) => skill.id),
      ]);
      return {
        id,
        name,
        source,
        servers,
        isMine: row.userId !== null,
        skills: skills.map(({ archivedAt, ...skill }) => ({
          ...skill,
          isArchived: archivedAt !== null,
        })),
        agents: agents
          .filter(({ newest }) =>
            [
              ...newest.skillIds,
              ...chosenTools.parse(newest.tools).map(({ serverId }) => serverId),
            ].some((used) => parts.has(used)),
          )
          .map(named)
          .toSorted((one, other) => one.name.localeCompare(other.name)),
      };
    });
  });
}

/** The lock keeps an installation from adding a part meanwhile. */
export function removePlugin(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, pluginId }: { workspaceId: string; pluginId: string },
): Promise<null> {
  const request = { userId: actor.id, workspaceId, lock: true } as const;
  return enter(database, request, async ({ records, role }) => {
    const found = await records.plugins.find(pluginId);
    if (!found) {
      return null;
    }
    if (found.servers.length > 0 && !can(role, "servers.manage")) {
      throw new Problem("forbidden");
    }
    for (const { id } of found.skills) {
      await archive({ records }, actor, await held({ records }, id));
      await records.skills.change(id, { part: ALONE });
    }
    for (const { id } of found.servers) {
      await records.connections.removeServer(id);
    }
    await records.plugins.remove(pluginId);
    return null;
  });
}
