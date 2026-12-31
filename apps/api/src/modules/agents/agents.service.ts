import { chosenTools } from "@company/shared";
import type {
  Agent,
  AgentAccess,
  AgentChange,
  AgentRoles,
  AgentSummary,
  AgentVersion,
} from "@company/shared";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { nameOf } from "../../database/actors.ts";
import { enter } from "../../database/gate.ts";
import type { Entry } from "../../database/gate.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { Problem } from "../../platform/problem.ts";
import { pickedModel } from "../models/picked-model.rules.ts";
import { stopTree } from "../runs/stop.service.ts";
import { jobOf, rolesOf } from "./agents.rules.ts";

export interface Target {
  workspaceId: string;
  agentId: string;
}

export type Records = Pick<Entry, "records">;

export type AgentRow = NonNullable<Awaited<ReturnType<WorkspaceRecords["agents"]["find"]>>>;
export type VersionRow = AgentRow["newest"];

export const toVersion = (row: VersionRow): AgentVersion => ({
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

export async function toAgent({ records }: Records, row: AgentRow, actor: Actor): Promise<Agent> {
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
    lastPicked: yours ? await records.threads.lastPicked(row.id, actor.id) : null,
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
export async function existing({ records }: Records, agentId: string): Promise<AgentRow> {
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
export async function checkRoles({ records }: Entry, { reads, edits }: AgentRoles) {
  const known = new Set((await records.readRoles.all()).map(({ id }) => id));
  if (![...reads, ...edits].every((id) => known.has(id))) {
    throw new Problem("invalid");
  }
}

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
    await entry.records.workspaces.record(actor.id, {
      kind: "agent.deleted",
      detail: { agentId, name: row.actor.name ?? "" },
    });
    return null;
  });
}
