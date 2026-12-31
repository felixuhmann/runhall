import { AGENT_SKILL_LIMIT, chosenTools } from "@company/shared";
import type {
  Agent,
  AgentAccess,
  AgentChange,
  AgentInput,
  AgentRoles,
  AgentSummary,
  AgentVersion,
  ChosenTools,
  CreateAgentInput,
  SaveAgentInput,
  SetAgentRolesInput,
} from "@company/shared";
import { jobOf } from "./agents.rules.ts";
import { nameOf } from "../../database/actors.ts";
import type { Told } from "./agents.repository.ts";
import { pickedModel } from "../models/picked-model.rules.ts";
import { stopTree } from "../runs/tasks.service.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { agentServers } from "../connections/connections.service.ts";
import { enter } from "../../database/gate.ts";
import type { Entry } from "../../database/gate.ts";
import { Problem } from "../../platform/problem.ts";
import type { Actor, Runtime } from "../../app/runtime.ts";

interface Target {
  workspaceId: string;
  agentId: string;
}

type Records = Pick<Entry, "records">;

type AgentRow = NonNullable<Awaited<ReturnType<WorkspaceRecords["agents"]["find"]>>>;
type VersionRow = AgentRow["newest"];

const toVersion = (row: VersionRow): AgentVersion => ({
  number: row.number,
  tools: chosenTools.parse(row.tools),
  instructions: row.instructions,
  model: pickedModel(row),
  skillIds: row.skillIds,
  by: nameOf(row.author),
  at: row.createdAt.toISOString(),
});

/**
 * A public agent has one version for everyone. Whoever made a private one always works with the
 * newest, and a teammate with the one they took.
 */
const versionOf = (row: AgentRow, actor: Pick<Actor, "id">): VersionRow | undefined => {
  if (!row.canUse) {
    return undefined;
  }
  return row.kind === "public" || row.createdBy === actor.id
    ? row.newest
    : row.shares.find(({ userId }) => userId === actor.id)?.taken;
};

const rolesOf = ({ roles }: Pick<AgentRow, "roles">): AgentRoles => {
  const granting = (wanted: "reads" | "edits") =>
    roles.flatMap(({ roleId, grants }) => (grants === wanted ? [roleId] : [])).toSorted();
  return { reads: granting("reads"), edits: granting("edits") };
};

const accessOf = (row: AgentRow): AgentAccess =>
  row.kind === "public" ? { kind: "public", ...rolesOf(row) } : { kind: "private" };

function toSummary(row: AgentRow, actor: Actor): AgentSummary {
  const { id, actor: named, newest, canEdit } = row;
  const yours = versionOf(row, actor);
  return {
    id,
    name: named.name ?? "",
    face: named.face ?? "",
    access: accessOf(row),
    canEdit,
    canUse: yours !== undefined,
    isNewer: yours !== undefined && yours.number < newest.number,
  };
}

async function toAgent({ records }: Records, row: AgentRow, actor: Actor): Promise<Agent> {
  const summary = toSummary(row, actor);
  const yours = versionOf(row, actor);
  return {
    ...summary,
    job: jobOf((yours ?? row.newest).instructions),
    creator: { userId: row.createdBy, name: nameOf(row.creator) },
    state: await records.agents.state(row.id),
    learns: row.learns,
    newest: toVersion(row.newest),
    yours: yours ? toVersion(yours) : null,
    lastPicked: yours ? await records.runs.lastPicked(row.id, actor.id) : null,
    shares: summary.canEdit
      ? row.shares
          .map(({ userId, member, taken }) => ({
            userId,
            name: member.user.name,
            version: taken.number,
          }))
          .toSorted((one, other) => one.name.localeCompare(other.name))
      : [],
  };
}

/** Needs a lock, because this takes several queries and access could end between them. */
async function existing({ records }: Records, agentId: string): Promise<AgentRow> {
  const row = await records.agents.find(agentId);
  if (!row) {
    throw new Problem("not_found");
  }
  return row;
}

/** An agent that the caller may change. It stays as it is until the transaction ends. */
export async function editable(entry: Records, agentId: string): Promise<AgentRow> {
  await entry.records.agents.lock(agentId);
  const row = await existing(entry, agentId);
  if (!row.canEdit) {
    throw new Problem("forbidden");
  }
  return row;
}

/** The version that a new run of this person gets, and the kind of the agent. */
export async function agentFor({ records }: Entry, agentId: string) {
  const [agent] = await records.agents.usable(agentId);
  if (!agent) {
    throw new Problem("not_found");
  }
  return { number: agent.number, kind: agent.kind, model: pickedModel(agent) };
}

/** Needs either workspace lock, so that nobody takes the agent away in between. */
export async function checkAgent({ records }: Pick<Entry, "records">, agentId: string) {
  if (!(await records.agents.canUse(agentId))) {
    throw new Problem("invalid");
  }
}

/** Needs either workspace lock, so that no role chosen here is deleted in between. */
async function checkRoles({ records }: Entry, { reads, edits }: AgentRoles) {
  const known = new Set((await records.readRoles.all()).map(({ id }) => id));
  if (![...reads, ...edits].every((id) => known.has(id))) {
    throw new Problem("invalid");
  }
}

const sameIds = (some: Array<string>, others: Array<string>) =>
  some.length === others.length && some.every((id) => others.includes(id));

const sameRoles = (some: AgentRoles, others: AgentRoles) =>
  sameIds(some.reads, others.reads) && sameIds(some.edits, others.edits);

const distinct = ({ reads, edits }: AgentRoles): AgentRoles => ({
  reads: [...new Set(reads)],
  edits: [...new Set(edits)],
});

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

export const isSameWork = (
  row: VersionRow,
  { instructions, model, skillIds }: Omit<Told, "tools">,
) =>
  row.instructions === instructions &&
  sameIds(row.skillIds, skillIds) &&
  row.connectionId === (model?.connectionId ?? null) &&
  row.model === (model?.model ?? null);

const sameTools = (row: VersionRow, tools: Told["tools"]) =>
  JSON.stringify(chosenTools.parse(row.tools)) === JSON.stringify(tools);

const hasSameName = (row: AgentRow, { name, face }: Pick<AgentInput, "name" | "face">) =>
  row.actor.name === name && row.actor.face === face;

export function listAgents(
  { database }: Runtime,
  actor: Actor,
  workspaceId: string,
): Promise<Array<AgentSummary>> {
  return enter(database, { userId: actor.id, workspaceId, lock: "shared" }, async (entry) =>
    (await entry.records.agents.all())
      .map((row) => toSummary(row, actor))
      .toSorted((one, other) => one.name.localeCompare(other.name)),
  );
}

export function readAgent(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, agentId }: Target,
): Promise<Agent> {
  return enter(database, { userId: actor.id, workspaceId, lock: "shared" }, async (entry) =>
    toAgent(entry, await existing(entry, agentId), actor),
  );
}

const CHANGES = 5;

export function readAgentChanges(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, agentId }: Target,
): Promise<Array<AgentChange>> {
  return enter(database, { userId: actor.id, workspaceId, lock: "shared" }, async (entry) => {
    const { kind } = await existing(entry, agentId);
    // Each person has a private agent for themselves, so nobody sees what it did for another one.
    const forId = kind === "private" ? actor.id : null;
    const changes = await entry.records.pages.changedBy(agentId, forId, CHANGES);
    return changes.map(({ id, title, at, thread }) => ({
      page: { id, title },
      at: at.toISOString(),
      thread,
    }));
  });
}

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
      await entry.records.record(actor.id, {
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

/** Adds a version unless the newest one already says this. */
async function saveVersion(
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
  await entry.records.record(authorId, {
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
      await entry.records.record(actor.id, {
        kind: "agent.changed",
        detail: { agentId, name: row.actor.name ?? "" },
      });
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
    const members = new Set((await records.members()).map(({ userId }) => userId));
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
      await records.record(actor.id, { kind: "agent.shared", detail: { agentId, userIds } });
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
      await records.record(actor.id, {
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
    await records.record(actor.id, {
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

/** Only for what it does unasked. It has no versions, because it says nothing about the work. */
export function setLearns(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, agentId }: Target,
  learns: boolean,
): Promise<Agent> {
  return enter(database, { userId: actor.id, workspaceId, lock: "shared" }, async (entry) => {
    await editable(entry, agentId);
    await entry.records.agents.setLearns(agentId, learns);
    return toAgent(entry, await existing(entry, agentId), actor);
  });
}

export function updateAgent(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, agentId }: Target,
  version: number,
): Promise<Agent> {
  return enter(database, { userId: actor.id, workspaceId, lock: "shared" }, async (entry) => {
    const row = await existing(entry, agentId);
    if (version > row.newest.number || !versionOf(row, actor)) {
      throw new Problem("not_found");
    }
    await entry.records.agents.take(agentId, actor.id, version);
    return toAgent(entry, await existing(entry, agentId), actor);
  });
}

/** Takes the lock alone, so that nobody begins a thread with it in between. */
export function deleteAgent(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, agentId }: Target,
): Promise<null> {
  return enter(database, { userId: actor.id, workspaceId, lock: true }, async (entry) => {
    const row = await editable(entry, agentId);
    for (const { id } of await entry.records.tasks.openThreadsOf(agentId)) {
      await stopTree(entry.records, id);
    }
    await entry.records.issues.releaseAgent(agentId);
    await entry.records.agents.remove(agentId);
    await entry.records.record(actor.id, {
      kind: "agent.deleted",
      detail: { agentId, name: row.actor.name ?? "" },
    });
    return null;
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
      await entry.records.record(actor.id, {
        kind: "agent.changed",
        detail: { agentId, name: row.actor.name ?? "" },
      });
      return toAgent(entry, await existing(entry, agentId), actor);
    },
  );
}
