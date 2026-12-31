import { isDeepStrictEqual } from "node:util";
import { chosenTools } from "@company/shared";
import type { Plugin, RemovePluginInput } from "@company/shared";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { enter } from "../../database/gate.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { Problem } from "../../platform/problem.ts";
import { checkManages } from "../connections/connections.service.ts";
import { ALONE } from "./skills.repository.ts";
import { archive, held, named } from "./skills.service.ts";

type PluginRow = Awaited<ReturnType<WorkspaceRecords["plugins"]["all"]>>[number];

/** What someone loses with it. An archived skill is gone already. */
const partsOf = ({ servers, skills }: Pick<PluginRow, "servers" | "skills">) =>
  new Set([...servers, ...skills.filter(({ archivedAt }) => !archivedAt)].map(({ id }) => id));

export function listPlugins(
  { database }: Runtime,
  { id: userId }: Actor,
  workspaceId: string,
): Promise<Array<Plugin>> {
  return enter(database, { userId, workspaceId, lock: "shared" }, async ({ records }) => {
    const agents = await records.agents.all();
    return (await records.plugins.all()).map(({ id, name, source, servers, skills, ...row }) => {
      const parts = partsOf({ servers, skills });
      const owner = agents.find((agent) => agent.id === row.agentId);
      return {
        id,
        name,
        source,
        servers,
        isMine: row.userId !== null,
        owner: owner ? named(owner) : null,
        skills: skills.map(({ archivedAt, ...skill }) => ({
          ...skill,
          isArchived: archivedAt !== null,
        })),
        agents: agents
          .filter(
            ({ id: agentId, newest }) =>
              agentId === row.agentId ||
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

/** Takes what the person was shown or nothing. The lock keeps the parts as they are meanwhile. */
export function removePlugin(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, pluginId }: { workspaceId: string; pluginId: string },
  { parts }: RemovePluginInput,
): Promise<null> {
  const request = { userId: actor.id, workspaceId, lock: true } as const;
  return enter(database, request, async (entry) => {
    const { records } = entry;
    const found = await records.plugins.find(pluginId);
    if (!found) {
      return null;
    }
    if (!isDeepStrictEqual(partsOf(found), new Set(parts))) {
      throw new Problem("changed_elsewhere");
    }
    if (found.agentId || found.servers.length > 0) {
      await checkManages(entry, found.agentId);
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
