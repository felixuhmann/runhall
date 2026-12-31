import { chosenTools } from "@company/shared";
import type { Agent, AgentVersion } from "@company/shared";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { enter } from "../../database/gate.ts";
import { Problem } from "../../platform/problem.ts";
import { pickedModel } from "../models/picked-model.rules.ts";
import type { Told } from "./agents.repository.ts";
import { sameIds } from "./agents.rules.ts";
import type { VersionRow, Records, AgentRow, Target } from "./agents.service.ts";
import { existing, toVersion, editable, toAgent } from "./agents.service.ts";

export const isSameWork = (
  row: VersionRow,
  { instructions, model, skillIds }: Omit<Told, "tools">,
) =>
  row.instructions === instructions &&
  sameIds(row.skillIds, skillIds) &&
  row.connectionId === (model?.connectionId ?? null) &&
  row.model === (model?.model ?? null);

export const sameTools = (row: VersionRow, tools: Told["tools"]) =>
  JSON.stringify(chosenTools.parse(row.tools)) === JSON.stringify(tools);

/** Adds a version unless the newest one already says this. */
export async function saveVersion(
  { records }: Records,
  actor: Pick<Actor, "id">,
  row: AgentRow,
  told: Told,
) {
  if (isSameWork(row.newest, told) && sameTools(row.newest, told.tools)) {
    return;
  }
  if (!(await records.agents.saveVersion(actor.id, row.id, row.newest.number + 1, told))) {
    throw new Problem("model_removed");
  }
}

export function listAgentVersions(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, agentId }: Target,
): Promise<Array<AgentVersion>> {
  return enter(database, { userId: actor.id, workspaceId, lock: "shared" }, async (entry) => {
    await existing(entry, agentId);
    return (await entry.records.agents.versions(agentId)).map(toVersion);
  });
}

export function restoreAgent(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, agentId }: Target,
  number: number,
  base: number,
): Promise<Agent> {
  return enter(database, { userId: actor.id, workspaceId, lock: "shared" }, async (entry) => {
    const row = await editable(entry, agentId);
    const old = await entry.records.agents.version(agentId, number);
    if (!old) {
      throw new Problem("not_found");
    }
    const told = {
      instructions: old.instructions,
      skillIds: old.skillIds,
      model: pickedModel(old),
      tools: chosenTools.parse(old.tools),
    };
    if (!isSameWork(row.newest, told) || !sameTools(row.newest, told.tools)) {
      if (row.newest.number !== base) {
        throw new Problem("changed_elsewhere");
      }
      await saveVersion(entry, actor, row, told);
      await entry.records.workspaces.record(actor.id, {
        kind: "agent.changed",
        detail: { agentId, name: row.actor.name ?? "" },
      });
    }
    return toAgent(entry, await existing(entry, agentId), actor);
  });
}
