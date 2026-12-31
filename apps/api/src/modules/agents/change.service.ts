import { AGENT_SKILL_LIMIT, chosenTools } from "@company/shared";
import type {
  Agent,
  AgentInput,
  ChosenTools,
  CreateAgentInput,
  SaveAgentInput,
} from "@company/shared";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { enter } from "../../database/gate.ts";
import type { Entry } from "../../database/gate.ts";
import { Problem } from "../../platform/problem.ts";
import { agentServers } from "../connections/access.service.ts";
import { pickedModel } from "../models/picked-model.rules.ts";
import { distinct, rolesOf, sameRoles } from "./agents.rules.ts";
import type { Records, AgentRow, Target } from "./agents.service.ts";
import { checkRoles, toAgent, editable, existing } from "./agents.service.ts";
import { isSameWork, saveVersion, sameTools } from "./versions.service.ts";

/**
 * A skill that is switched on now has to be there for the agent. One that was on stays, also when
 * it is archived or a Mine skill of someone else, so that nobody switches it off unseen.
 */
async function checkSkills(
  { records }: Records,
  agent: Pick<AgentRow, "id" | "kind">,
  wanted: Array<string>,
  held: Array<string> = [],
) {
  const added = wanted.filter((id) => !held.includes(id));
  if (!(await records.skills.areInUse(added, agent))) {
    throw new Problem("skill_gone");
  }
}

const hasSameName = (row: AgentRow, { name, face }: Pick<AgentInput, "name" | "face">) =>
  row.actor.name === name && row.actor.face === face;

/**
 * Anyone creates either kind. Whoever creates a public agent chooses its roles freely, but not so
 * that they could neither use nor edit it, because then nothing would show them that it exists.
 */
export function createAgent(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, agentId }: Target,
  { access, ...input }: CreateAgentInput,
): Promise<Agent> {
  return enter(database, { userId: actor.id, workspaceId, lock: "shared" }, async (entry) => {
    const { agents } = entry.records;
    const isNew = await agents.reserve(agentId, input);
    if (isNew) {
      if (access.kind === "public") {
        await checkRoles(entry, access);
      }
      await checkSkills(entry, { id: agentId, kind: access.kind }, input.skillIds);
      if (!(await agents.create(actor.id, agentId, { ...input, tools: [] }, access))) {
        throw new Problem("model_removed");
      }
      await entry.records.workspaces.record(actor.id, {
        kind: "agent.created",
        detail: { agentId, name: input.name },
      });
    }
    const row = await agents.find(agentId);
    if (isNew && !row) {
      throw new Problem("invalid");
    }
    if (
      row?.createdBy !== actor.id ||
      row.kind !== access.kind ||
      (access.kind === "public" && !sameRoles(rolesOf(row), distinct(access))) ||
      !hasSameName(row, input) ||
      !isSameWork(row.newest, input)
    ) {
      throw new Problem("already_created");
    }
    return toAgent(entry, row, actor);
  });
}

/** Needs `editable`. People and the agent itself change it here, with the same checks and history. */
export async function changeAgent(
  entry: Records,
  authorId: string,
  row: AgentRow,
  input: AgentInput,
) {
  await checkSkills(entry, row, input.skillIds, row.newest.skillIds);
  await entry.records.agents.rename(row.id, input);
  await saveVersion(entry, { id: authorId }, row, {
    ...input,
    tools: chosenTools.parse(row.newest.tools),
  });
  await entry.records.workspaces.record(authorId, {
    kind: "agent.changed",
    detail: { agentId: row.id, name: input.name },
  });
}

export function saveAgent(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, agentId }: Target,
  { base, ...input }: SaveAgentInput,
): Promise<Agent> {
  return enter(database, { userId: actor.id, workspaceId, lock: "shared" }, async (entry) => {
    const row = await editable(entry, agentId);
    if (!hasSameName(row, input) || !isSameWork(row.newest, input)) {
      if (row.newest.number !== base.version || !hasSameName(row, base)) {
        throw new Problem("changed_elsewhere");
      }
      await changeAgent(entry, actor.id, row, input);
    }
    return toAgent(entry, await existing(entry, agentId), actor);
  });
}

/**
 * Switches one skill on or off in the newest version, and leaves everything else in it as it is. So
 * nothing that someone else changed meanwhile can get lost.
 */
export async function switchSkill(
  entry: Entry,
  actor: Actor,
  { agentId, skillId }: { agentId: string; skillId: string },
  isOn: boolean,
) {
  const row = await editable(entry, agentId);
  const { instructions, skillIds: held } = row.newest;
  const others = held.filter((id) => id !== skillId);
  const skillIds = isOn ? [...others, skillId] : others;
  if (skillIds.length > AGENT_SKILL_LIMIT) {
    throw new Problem("skill_refused", {
      detail: `An agent can have at most ${AGENT_SKILL_LIMIT} skills switched on. Switch another one off first.`,
    });
  }
  await checkSkills(entry, row, skillIds, held);
  await saveVersion(entry, actor, row, {
    instructions,
    skillIds,
    model: pickedModel(row.newest),
    tools: chosenTools.parse(row.newest.tools),
  });
}

export function setAgentTools(
  runtime: Runtime,
  actor: Actor,
  { workspaceId, agentId }: Target,
  { base, tools }: { base: number; tools: ChosenTools },
) {
  return enter(
    runtime.database,
    { workspaceId, userId: actor.id, lock: "shared" },
    async (entry) => {
      const row = await editable(entry, agentId);
      if (sameTools(row.newest, tools)) {
        return toAgent(entry, row, actor);
      }
      if (row.newest.number !== base) {
        throw new Problem("changed_elsewhere");
      }
      const servers = await agentServers(runtime, entry.records, agentId);
      const seen = new Set<string>();
      for (const tool of tools) {
        const key = tool.serverId + tool.name;
        const account = servers.find((item) => item.id === tool.serverId)?.accounts[0];
        if (
          seen.has(key) ||
          account?.status !== "ready" ||
          !account.tools.some(
            (item) => item.name === tool.name && item.fingerprint === tool.fingerprint,
          )
        ) {
          throw new Problem("changed_elsewhere");
        }
        seen.add(key);
      }
      await saveVersion(entry, actor, row, {
        instructions: row.newest.instructions,
        skillIds: row.newest.skillIds,
        model: pickedModel(row.newest),
        tools,
      });
      await entry.records.workspaces.record(actor.id, {
        kind: "agent.changed",
        detail: { agentId, name: row.actor.name ?? "" },
      });
      return toAgent(entry, await existing(entry, agentId), actor);
    },
  );
}
