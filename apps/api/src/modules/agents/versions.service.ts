import { chosenTools } from "@company/shared";
import type { Agent, AgentInput, AgentVersion } from "@company/shared";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { enter } from "../../database/gate.ts";
import { Problem } from "../../platform/problem.ts";
import { pickedModel } from "../models/picked-model.rules.ts";
import type { Told } from "./agents.repository.ts";
import { sameIds } from "./agents.rules.ts";
import type { VersionRow, Records, AgentRow, Target } from "./agents.service.ts";
import { existing, toVersion, editable, toAgent } from "./agents.service.ts";

type Named = Pick<AgentInput, "name" | "face">;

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

export const hasSameName = (row: AgentRow, { name, face }: Named) =>
  row.actor.name === name && row.actor.face === face;

/**
 * Saves what an agent is told from now on as a version, and records the change. Without a new `named`
 * it keeps its name and face. Does nothing when the agent is like this already. Needs `editable`.
 */
export async function saveVersion(
  { records: { agents, workspaces } }: Records,
  authorId: string,
  row: AgentRow,
  told: Told,
  named?: Named,
): Promise<void> {
  const isRenamed = named !== undefined && !hasSameName(row, named);
  if (isRenamed) {
    await agents.rename(row.id, named);
  }
  const isNew = !isSameWork(row.newest, told) || !sameTools(row.newest, told.tools);
  if (isNew && !(await agents.saveVersion(authorId, row.id, row.newest.number + 1, told))) {
    throw new Problem("model_removed");
  }
  if (isNew || isRenamed) {
    await workspaces.record(authorId, {
      kind: "agent.changed",
      detail: { agentId: row.id, name: named?.name ?? row.actor.name ?? "" },
    });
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
      await saveVersion(entry, actor.id, row, told);
    }
    return toAgent(entry, await existing(entry, agentId), actor);
  });
}
