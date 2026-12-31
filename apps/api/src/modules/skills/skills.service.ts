import type {
  Audience,
  Skill,
  SkillSource,
  SkillSummary,
  SkillVersion,
  SkillVersionSummary,
} from "@company/shared";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { nameOf } from "../../database/actors.ts";
import { enter } from "../../database/gate.ts";
import type { Entry } from "../../database/gate.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { Problem } from "../../platform/problem.ts";
import { switchSkill } from "../agents/change.service.ts";
import { checkManages } from "../connections/connections.service.ts";
import { SkillError } from "./files.rules.ts";
import { requiredServers, frontmatterFields } from "./markdown.rules.ts";
import type { Owner } from "./skills.repository.ts";
import { ALONE } from "./skills.rules.ts";

export interface Target {
  workspaceId: string;
  skillId: string;
}

export type Records = Pick<Entry, "records">;
/** Who signs: a person, or an agent that learns. */
export type Author = Pick<Actor, "id">;
export type SkillRow = NonNullable<Awaited<ReturnType<WorkspaceRecords["skills"]["find"]>>>;
export type VersionRow = SkillRow["newest"];
export type ListedRow = Awaited<ReturnType<WorkspaceRecords["skills"]["all"]>>[number];
export type Source = VersionRow["source"];
export type Pinned = Extract<Source, { kind: "github" }>;

/** What is wrong with a folder or its source, in words for the person who chose it. */
export async function orRefuse<T>(work: () => Promise<T> | T): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof SkillError) {
      throw new Problem("skill_refused", { detail: error.message });
    }
    throw error;
  }
}

export const ownerFor = (actor: Actor, audience: Audience): Owner => ({
  userId: audience.kind === "mine" ? actor.id : null,
  agentId: audience.kind === "agent" ? audience.agentId : null,
});
export const isSameOwner = (one: Owner, other: Owner) =>
  one.userId === other.userId && one.agentId === other.agentId;

const sourceOf = ({ newest: { source }, latest }: ListedRow): SkillSource =>
  source.kind === "github" ? { ...source, latest } : { kind: source.kind };

export const toVersionSummary = (
  row: Omit<ListedRow["newest"], "frontmatter">,
): SkillVersionSummary => ({
  number: row.number,
  name: row.name,
  reason: row.reason,
  commit: row.source.kind === "github" ? row.source.commit : null,
  by: nameOf(row.author),
  at: row.createdAt.toISOString(),
});

export function detailsOf(frontmatter: unknown) {
  const fields = frontmatterFields.parse(frontmatter);
  delete fields.requires;
  if (fields.metadata) {
    delete fields.metadata.requires;
    if (!Object.keys(fields.metadata).length) {
      delete fields.metadata;
    }
  }
  return Object.entries(fields).map(([name, value]) => ({
    name,
    value: typeof value === "string" ? value : JSON.stringify(value),
  }));
}

export async function toVersion(
  { records: { skillFiles } }: Entry,
  skillId: string,
  row: VersionRow,
): Promise<SkillVersion> {
  return {
    ...toVersionSummary(row),
    description: row.description,
    body: row.body,
    details: detailsOf(row.frontmatter),
    files: await skillFiles.list(skillId, row.number),
  };
}

type AgentRow = Awaited<ReturnType<WorkspaceRecords["agents"]["all"]>>[number];

/** Whoever uses an agent corrects what it learned. What someone added for it, only its editors change. */
export const isForEditors = ({ agentId, createdBy }: Pick<ListedRow, "agentId" | "createdBy">) =>
  agentId !== null && createdBy !== agentId;

export const named = ({ id, actor }: AgentRow) => ({
  id,
  name: actor.name ?? "",
  face: actor.face ?? "",
});

export function toSummary(row: ListedRow, agents: Array<AgentRow>): SkillSummary {
  const { id, newest } = row;
  const owner = agents.find((agent) => agent.id === row.agentId);
  return {
    id,
    name: newest.name,
    description: newest.description,
    requires: requiredServers(newest.frontmatter),
    isMine: row.userId !== null,
    owner: owner ? named(owner) : null,
    canEdit: !isForEditors(row) || owner?.canEdit === true,
    maker: agents.find((agent) => agent.id === row.createdBy)?.id ?? null,
    isArchived: row.archivedAt !== null,
    forAll: row.forAll,
    source: sourceOf(row),
    plugin: row.plugin,
    version: newest.number,
    by: nameOf(newest.author),
    at: newest.createdAt.toISOString(),
    agents: agents
      .flatMap((agent) =>
        agent.newest.skillIds.includes(id) || [row.agentId, row.createdBy].includes(agent.id)
          ? [named(agent)]
          : [],
      )
      .toSorted((one, other) => one.name.localeCompare(other.name)),
  };
}

/** Needs a lock, because this takes several queries and access could end between them. */
export async function existing({ records }: Records, skillId: string): Promise<SkillRow> {
  const row = await records.skills.find(skillId);
  if (!row) {
    throw new Problem("not_found");
  }
  return row;
}

export async function describe(entry: Entry, skillId: string): Promise<Skill> {
  const row = await existing(entry, skillId);
  return {
    ...toSummary(row, await entry.records.agents.all()),
    newest: await toVersion(entry, skillId, row.newest),
  };
}

/** A skill that stays as it is until the transaction ends. */
export async function held(entry: Records, skillId: string): Promise<SkillRow> {
  await entry.records.skills.lock(skillId);
  return existing(entry, skillId);
}

/** Like `held`, for a person who may change it. */
export async function editable(entry: Entry, skillId: string): Promise<SkillRow> {
  const row = await held(entry, skillId);
  if (isForEditors(row)) {
    await checkManages(entry, row.agentId);
  }
  return row;
}

export const shared = (actor: Actor, workspaceId: string) =>
  ({ userId: actor.id, workspaceId, lock: "shared" }) as const;

/** An agent uses its own instead of a team skill of the same name, so only its own names count there. */
export async function checkName(
  { records }: Records,
  name: string,
  skillId: string,
  { agentId }: Owner,
) {
  if (!agentId && (await records.skills.isNameTaken(name, null, skillId))) {
    throw new Problem("skill_exists");
  }
}

export function listAllSkills(
  { database }: Runtime,
  actor: Actor,
  workspaceId: string,
): Promise<Array<SkillSummary>> {
  return enter(database, shared(actor, workspaceId), async ({ records }) => {
    const agents = await records.agents.all();
    return (await records.skills.all())
      .map((row) => toSummary(row, agents))
      .toSorted((one, other) => one.name.localeCompare(other.name));
  });
}

export function readSkill(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, skillId }: Target,
): Promise<Skill> {
  return enter(database, shared(actor, workspaceId), (entry) => describe(entry, skillId));
}

/** Needs `held`. Nothing is deleted, so runs, agents and the history still name it. */
export async function archive({ records }: Records, author: Author, row: SkillRow) {
  if (!row.archivedAt) {
    await records.skills.change(row.id, { archivedAt: new Date() });
    await records.workspaces.record(author.id, {
      kind: "skill.archived",
      detail: { skillId: row.id },
    });
  }
}

export function archiveSkill(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, skillId }: Target,
): Promise<null> {
  return enter(database, shared(actor, workspaceId), async (entry) => {
    await archive(entry, actor, await editable(entry, skillId));
    return null;
  });
}

export async function unarchive(entry: Entry, actor: Actor, row: SkillRow) {
  const skillId = row.id;
  if (row.archivedAt) {
    // A changed copy that a private agent made has the name of the team skill, and is used instead.
    const isLearned = row.userId !== null && row.createdBy !== row.userId;
    if (!isLearned) {
      await checkName(entry, row.newest.name, skillId, row);
    }
    if (!(await entry.records.skills.change(skillId, { archivedAt: null }))) {
      throw new Problem("skill_exists");
    }
    await entry.records.workspaces.record(actor.id, {
      kind: "skill.unarchived",
      detail: { skillId },
    });
  }
}
export function unarchiveSkill(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, skillId }: Target,
): Promise<Skill> {
  return enter(database, shared(actor, workspaceId), async (entry) => {
    const row = await editable(entry, skillId);
    await unarchive(entry, actor, row);
    return describe(entry, skillId);
  });
}

/** Belongs to one person or one agent. Everyone sees and changes a team skill. */
export const isOwned = ({ userId, agentId }: Owner) => userId !== null || agentId !== null;

/**
 * Only its person sees a Mine skill, and only those who can use an agent see what it learned. So
 * nobody else can do this. It never goes back. It leaves its plugin, which stays whose it was. An
 * agent that had it as its own keeps it, switched on like any other, unless it is archived.
 */
export function makeTeamSkill(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, skillId }: Target,
): Promise<Skill> {
  return enter(database, { userId: actor.id, workspaceId, lock: true }, async (entry) => {
    const row = await editable(entry, skillId);
    if (isOwned(row)) {
      const forTeam = { userId: null, agentId: null, part: ALONE };
      if (!(await entry.records.skills.change(skillId, forTeam))) {
        throw new Problem("skill_exists");
      }
      if (row.agentId && isForEditors(row) && !row.archivedAt) {
        await switchSkill(entry, actor, { agentId: row.agentId, skillId }, true);
      }
      await entry.records.plugins.removeEmpty();
      await entry.records.workspaces.record(actor.id, {
        kind: "skill.shared",
        detail: { skillId },
      });
    }
    return describe(entry, skillId);
  });
}

export function setSkillForAll(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, skillId }: Target,
  forAll: boolean,
): Promise<Skill> {
  return enter(database, shared(actor, workspaceId), async (entry) => {
    const row = await held(entry, skillId);
    if (isOwned(row)) {
      throw new Problem("invalid");
    }
    if (row.archivedAt) {
      throw new Problem("skill_gone");
    }
    await entry.records.skills.change(skillId, { forAll });
    return describe(entry, skillId);
  });
}

export function switchSkillOf(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, skillId, agentId }: Target & { agentId: string },
  isOn: boolean,
): Promise<Skill> {
  return enter(database, shared(actor, workspaceId), async (entry) => {
    await existing(entry, skillId);
    await switchSkill(entry, actor, { agentId, skillId }, isOn);
    return describe(entry, skillId);
  });
}

export type GitHub = Pick<Runtime, "gitHub">;
