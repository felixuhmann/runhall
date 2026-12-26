import type {
  Agent,
  AgentInput,
  AgentSummary,
  AgentVersion,
  SaveAgentInput,
} from "@company/shared";
import { canEditAgent, jobOf } from "../domain/agent.ts";
import { nameOf } from "../repositories/actor-records.ts";
import { pickedModel } from "../repositories/picked-model.ts";
import type { WorkspaceRecords } from "../repositories/workspace-records.ts";
import { enter } from "./gate.ts";
import type { Entry } from "./gate.ts";
import { Problem } from "./problem.ts";
import type { Actor, Runtime } from "./runtime.ts";

interface Target {
  workspaceId: string;
  agentId: string;
}

type AgentRow = NonNullable<Awaited<ReturnType<WorkspaceRecords["agents"]["find"]>>>;
type VersionRow = AgentRow["newest"];

const toVersion = (row: VersionRow): AgentVersion => ({
  number: row.number,
  instructions: row.instructions,
  model: pickedModel(row),
  by: nameOf(row.author),
  at: row.createdAt.toISOString(),
});

/** Whoever made an agent always works with the newest version, and a teammate with the one they took. */
const versionOf = (row: AgentRow, actor: Pick<Actor, "id">): VersionRow | undefined =>
  row.createdBy === actor.id
    ? row.newest
    : row.shares.find(({ userId }) => userId === actor.id)?.taken;

function describe(row: AgentRow, { role }: Entry, actor: Actor) {
  const { id, actor: named, creator, createdBy, newest } = row;
  const yours = versionOf(row, actor);
  return {
    yours,
    described: {
      id,
      name: named.name ?? "",
      face: named.face ?? "",
      job: jobOf((yours ?? newest).instructions),
      creator: { userId: createdBy, name: nameOf(creator) },
      canEdit: canEditAgent(row, { userId: actor.id, role }),
    },
  };
}

function toSummary(row: AgentRow, entry: Entry, actor: Actor): AgentSummary {
  const { yours, described } = describe(row, entry, actor);
  return {
    ...described,
    canUse: yours !== undefined,
    isNewer: yours !== undefined && yours.number < row.newest.number,
  };
}

function toAgent(row: AgentRow, entry: Entry, actor: Actor): Agent {
  const { yours, described } = describe(row, entry, actor);
  return {
    ...described,
    newest: toVersion(row.newest),
    yours: yours ? toVersion(yours) : null,
    shares: described.canEdit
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

async function existing({ records }: Entry, agentId: string): Promise<AgentRow> {
  const row = await records.agents.find(agentId);
  if (!row) {
    throw new Problem("not_found");
  }
  return row;
}

/** An agent that the caller may change. It stays as it is until the transaction ends. */
async function editable(entry: Entry, actor: Actor, agentId: string): Promise<AgentRow> {
  await entry.records.agents.lock(agentId);
  const row = await existing(entry, agentId);
  if (!canEditAgent(row, { userId: actor.id, role: entry.role })) {
    throw new Problem("forbidden");
  }
  return row;
}

/** The version that a new run of this person gets. */
export async function agentFor(entry: Entry, actor: Actor, agentId: string): Promise<AgentVersion> {
  const yours = versionOf(await existing(entry, agentId), actor);
  if (!yours) {
    throw new Problem("not_found");
  }
  return toVersion(yours);
}

type Told = Pick<AgentInput, "instructions" | "model">;

const isSameWork = (row: VersionRow, { instructions, model }: Told) =>
  row.instructions === instructions &&
  row.connectionId === (model?.connectionId ?? null) &&
  row.model === (model?.model ?? null);

const isNamed = (row: AgentRow, { name, face }: Pick<AgentInput, "name" | "face">) =>
  row.actor.name === name && row.actor.face === face;

export function listAgents(
  { database }: Runtime,
  actor: Actor,
  workspaceId: string,
): Promise<Array<AgentSummary>> {
  return enter(database, { userId: actor.id, workspaceId }, async (entry) =>
    (await entry.records.agents.all())
      .map((row) => toSummary(row, entry, actor))
      .toSorted((one, other) => one.name.localeCompare(other.name)),
  );
}

export function readAgent(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, agentId }: Target,
): Promise<Agent> {
  return enter(database, { userId: actor.id, workspaceId }, async (entry) =>
    toAgent(await existing(entry, agentId), entry, actor),
  );
}

export function createAgent(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, agentId }: Target,
  input: AgentInput,
): Promise<Agent> {
  return enter(database, { userId: actor.id, workspaceId, lock: "shared" }, async (entry) => {
    const { agents } = entry.records;
    if (await agents.reserve(agentId, input)) {
      if (!(await agents.create(actor.id, agentId, input))) {
        throw new Problem("model_removed");
      }
      await entry.records.record(actor.id, {
        kind: "agent.created",
        detail: { agentId, name: input.name },
      });
    }
    const row = await agents.find(agentId);
    if (row?.createdBy !== actor.id || !isNamed(row, input) || !isSameWork(row.newest, input)) {
      throw new Problem("already_created");
    }
    return toAgent(row, entry, actor);
  });
}

/** Adds a version unless the newest one already says this. */
async function saveVersion({ records }: Entry, actor: Actor, row: AgentRow, told: Told) {
  if (isSameWork(row.newest, told)) {
    return;
  }
  if (!(await records.agents.saveVersion(actor.id, row.id, row.newest.number + 1, told))) {
    throw new Problem("model_removed");
  }
}

export function saveAgent(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, agentId }: Target,
  { base, ...input }: SaveAgentInput,
): Promise<Agent> {
  return enter(database, { userId: actor.id, workspaceId, lock: "shared" }, async (entry) => {
    const row = await editable(entry, actor, agentId);
    if (!isNamed(row, input) || !isSameWork(row.newest, input)) {
      if (row.newest.number !== base.version || !isNamed(row, base)) {
        throw new Problem("changed_elsewhere");
      }
      await entry.records.agents.rename(agentId, input);
      await saveVersion(entry, actor, row, input);
      await entry.records.record(actor.id, {
        kind: "agent.changed",
        detail: { agentId, name: input.name },
      });
    }
    return toAgent(await existing(entry, agentId), entry, actor);
  });
}

export function listAgentVersions(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, agentId }: Target,
): Promise<Array<AgentVersion>> {
  return enter(database, { userId: actor.id, workspaceId }, async (entry) => {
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
    const row = await editable(entry, actor, agentId);
    const old = (await entry.records.agents.versions(agentId)).find((it) => it.number === number);
    if (!old) {
      throw new Problem("not_found");
    }
    const told = { instructions: old.instructions, model: pickedModel(old) };
    if (!isSameWork(row.newest, told)) {
      if (row.newest.number !== base) {
        throw new Problem("changed_elsewhere");
      }
      await saveVersion(entry, actor, row, told);
      await entry.records.record(actor.id, {
        kind: "agent.changed",
        detail: { agentId, name: row.actor.name ?? "" },
      });
    }
    return toAgent(await existing(entry, agentId), entry, actor);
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
    const row = await editable(entry, actor, agentId);
    const members = new Set((await records.members()).map(({ userId }) => userId));
    if (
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
    return toAgent(await existing(entry, agentId), entry, actor);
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
    const row = await editable(entry, actor, agentId);
    if (row.shares.some((share) => share.userId === userId)) {
      await records.actingAs(userId, async () => {
        for (const run of await records.runs.underWayWith(agentId)) {
          await records.runs.stop(run);
        }
      });
      await records.agents.unshare(agentId, userId);
      await records.record(actor.id, {
        kind: "agent.unshared",
        detail: { agentId, userIds: [userId] },
      });
    }
    return toAgent(await existing(entry, agentId), entry, actor);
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
    return toAgent(await existing(entry, agentId), entry, actor);
  });
}

/** Takes the lock alone, so that nobody begins a thread with it in between. */
export function deleteAgent(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, agentId }: Target,
): Promise<null> {
  return enter(database, { userId: actor.id, workspaceId, lock: true }, async (entry) => {
    const row = await editable(entry, actor, agentId);
    await entry.records.agents.remove(agentId);
    await entry.records.record(actor.id, {
      kind: "agent.deleted",
      detail: { agentId, name: row.actor.name ?? "" },
    });
    return null;
  });
}
