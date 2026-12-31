import { isDeepStrictEqual } from "node:util";
import { textOf } from "@company/shared";
import type {
  ApplySkillUpdateInput,
  Audience,
  CopySkillInput,
  CreateSkillInput,
  InstallSkillsInput,
  PreviewSkillsInput,
  SaveSkillInput,
  Skill,
  SkillPreview,
  SkillSource,
  SkillSummary,
  SkillUpdate,
  SkillVersion,
  SkillVersionSummary,
} from "@company/shared";
import { SOURCE_CHECK_MS } from "../runs/limits.rules.ts";
import {
  changedFiles,
  folderHash,
  requiredServers,
  checkWritten,
  frontmatterFields,
  isScript,
  SkillError,
  writeFolder,
} from "./markdown.rules.ts";
import type { Skill as Folder, SkillEntry, SkillFolder } from "./markdown.rules.ts";
import type { UsedSkill } from "./loaded-skill.text.ts";
import { readZip, writeZip } from "./zip.rules.ts";
import { nameOf } from "../../database/actors.ts";
import { ALONE } from "./skills.repository.ts";
import type { NewVersion, Owner } from "./skills.repository.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import {
  checkManages,
  installedServer,
  installServer,
} from "../connections/connections.service.ts";
import { addressOf, safeAddress } from "../connections/oauth.client.ts";
import { switchSkill } from "../agents/agents.service.ts";
import { enter } from "../../database/gate.ts";
import type { Entry } from "../../database/gate.ts";
import { Problem } from "../../platform/problem.ts";
import type { Actor, Runtime } from "../../app/runtime.ts";
import type { GitHubSource } from "./sources.rules.ts";
import { listSkills, parseGitHubSource, readGitHub } from "./sources.rules.ts";

interface Target {
  workspaceId: string;
  skillId: string;
}

type Records = Pick<Entry, "records">;
/** Who signs: a person, or an agent that learns. */
type Author = Pick<Actor, "id">;
type SkillRow = NonNullable<Awaited<ReturnType<WorkspaceRecords["skills"]["find"]>>>;
type VersionRow = SkillRow["newest"];
type ListedRow = Awaited<ReturnType<WorkspaceRecords["skills"]["all"]>>[number];
type Source = VersionRow["source"];
type Pinned = Extract<Source, { kind: "github" }>;

/** What is wrong with a folder or its source, in words for the person who chose it. */
async function orRefuse<T>(work: () => Promise<T> | T): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof SkillError) {
      throw new Problem("skill_refused", { detail: error.message });
    }
    throw error;
  }
}

const ownerFor = (actor: Actor, audience: Audience): Owner => ({
  userId: audience.kind === "mine" ? actor.id : null,
  agentId: audience.kind === "agent" ? audience.agentId : null,
});
const audienceOf = ({ userId, agentId }: Owner): Audience =>
  agentId ? { kind: "agent", agentId } : { kind: userId ? "mine" : "team" };
const isSameOwner = (one: Owner, other: Owner) =>
  one.userId === other.userId && one.agentId === other.agentId;

const sourceOf = ({ newest: { source }, latest }: ListedRow): SkillSource =>
  source.kind === "github" ? { ...source, latest } : { kind: source.kind };

const toVersionSummary = (row: Omit<ListedRow["newest"], "frontmatter">): SkillVersionSummary => ({
  number: row.number,
  name: row.name,
  reason: row.reason,
  commit: row.source.kind === "github" ? row.source.commit : null,
  by: nameOf(row.author),
  at: row.createdAt.toISOString(),
});

function detailsOf(frontmatter: unknown) {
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

async function toVersion(
  { records: { skills } }: Entry,
  skillId: string,
  row: VersionRow,
): Promise<SkillVersion> {
  return {
    ...toVersionSummary(row),
    description: row.description,
    body: row.body,
    details: detailsOf(row.frontmatter),
    files: await skills.files(skillId, row.number),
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

function toSummary(row: ListedRow, agents: Array<AgentRow>): SkillSummary {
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
async function existing({ records }: Records, skillId: string): Promise<SkillRow> {
  const row = await records.skills.find(skillId);
  if (!row) {
    throw new Problem("not_found");
  }
  return row;
}

async function describe(entry: Entry, skillId: string): Promise<Skill> {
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
async function editable(entry: Entry, skillId: string): Promise<SkillRow> {
  const row = await held(entry, skillId);
  if (isForEditors(row)) {
    await checkManages(entry, row.agentId);
  }
  return row;
}

const shared = (actor: Actor, workspaceId: string) =>
  ({ userId: actor.id, workspaceId, lock: "shared" }) as const;

/** An agent uses its own instead of a team skill of the same name, so only its own names count there. */
async function checkName({ records }: Records, name: string, skillId: string, { agentId }: Owner) {
  if (!agentId && (await records.skills.isNameTaken(name, null, skillId))) {
    throw new Problem("skill_exists");
  }
}

const bytesOf = (content: string) => Buffer.from(content, "base64");

/** Every folder that is stored goes through here, so what can be saved can also be downloaded. */
export function versionOf(folder: Folder, reason: string, source: Source): NewVersion {
  const [, ...files] = writeFolder(folder);
  return {
    name: folder.name,
    description: folder.description,
    body: folder.body,
    frontmatter: frontmatterFields.parse(folder.frontmatter),
    reason,
    source,
    files: files.map(({ path, bytes, mode }) => ({ path, bytes, isExecutable: mode === 0o755 })),
  };
}

/** The whole folder of one version, for a comparison, a copy or a zip. */
export async function folderOf(
  { records }: Records,
  skillId: string,
  row: VersionRow,
): Promise<Folder> {
  return {
    name: row.name,
    description: row.description,
    body: row.body,
    frontmatter: frontmatterFields.parse(row.frontmatter),
    files: await records.skills.contents(skillId, row.number),
  };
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

/**
 * Adds a skill with a stable ID. A repeat finds what the first request added, and
 * one that says something else is refused, so that nobody takes it for saved.
 */
async function addSkill(
  entry: Entry,
  actor: Actor,
  skillId: string,
  owner: Owner,
  version: NewVersion,
  part = ALONE,
) {
  const { skills } = entry.records;
  if (owner.agentId) {
    await checkManages(entry, owner.agentId);
  }
  if (await skills.create(actor.id, skillId, owner, version, part)) {
    return checkName(entry, version.name, skillId, owner);
  }
  const known = await skills.find(skillId);
  if (!known) {
    throw new Problem("skill_exists");
  }
  const first = await oldVersion(entry, skillId, 1);
  const { frontmatter, reason, source } = version;
  const isSame =
    known.createdBy === actor.id &&
    isSameOwner(known, owner) &&
    first.reason === reason &&
    isDeepStrictEqual(first.source, source) &&
    changedFiles(await folderOf(entry, skillId, first), {
      ...version,
      frontmatter: frontmatterFields.parse(frontmatter),
    }).length === 0;
  if (!isSame) {
    throw new Problem("already_created");
  }
}

/** Adds a skill that someone wrote. Everything happens in the transaction of the caller, or nothing. */
export const addWrittenSkill = (
  entry: Entry,
  actor: Actor,
  skillId: string,
  { audience, files, name, description, body }: CreateSkillInput,
): Promise<Skill> =>
  orRefuse(async () => {
    const folder = {
      ...checkWritten({ name, description, body, frontmatter: {} }),
      files: files.map((file) => ({ ...file, bytes: bytesOf(file.content) })),
    };
    const version = versionOf(folder, "", { kind: "written" });
    await addSkill(entry, actor, skillId, ownerFor(actor, audience), version);
    return describe(entry, skillId);
  });

export const createSkill = (
  { database }: Runtime,
  actor: Actor,
  { workspaceId, skillId }: Target,
  written: CreateSkillInput,
): Promise<Skill> =>
  enter(database, shared(actor, workspaceId), (entry) =>
    addWrittenSkill(entry, actor, skillId, written),
  );

/** Files without new bytes are taken over from the version the person started from. */
export function saveSkill(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, skillId }: Target,
  { base, reason, files, name, description, body }: SaveSkillInput,
): Promise<Skill> {
  return orRefuse(() =>
    enter(database, shared(actor, workspaceId), async (entry) => {
      const row = await editable(entry, skillId);
      const { archivedAt, newest } = row;
      if (newest.source.kind === "github") {
        throw new Problem("skill_pinned");
      }
      if (archivedAt) {
        throw new Problem("skill_gone");
      }
      const before = await folderOf(entry, skillId, newest);
      const bytesIn = (path: string) => {
        const kept = before.files.find((file) => file.path === path);
        if (!kept) {
          throw new SkillError(
            `${path} is no longer in the newest version. Remove it from the list, or add it again.`,
          );
        }
        return kept.bytes;
      };
      const folder = {
        ...checkWritten({ name, description, body, frontmatter: before.frontmatter }),
        files: files.map(({ path, content, isExecutable }) => ({
          path,
          isExecutable,
          bytes: content === null ? bytesIn(path) : bytesOf(content),
        })),
      };
      const version = versionOf(folder, reason, newest.source);
      if (changedFiles(before, folder).length === 0) {
        return describe(entry, skillId);
      }
      if (newest.number !== base) {
        throw new Problem("changed_elsewhere");
      }
      await saveVersion(entry, actor, row, version);
      return describe(entry, skillId);
    }),
  );
}

/** Needs `held`. Two can keep one name, when one is Mine, but nobody gives a skill such a name. */
export async function saveVersion(
  entry: Records,
  author: Author,
  row: SkillRow,
  version: NewVersion,
  look?: Pick<SkillRow, "checkedAt" | "latest">,
) {
  const { id, newest } = row;
  if (version.name !== newest.name) {
    await checkName(entry, version.name, id, row);
  }
  const { skills } = entry.records;
  if (!(await skills.saveVersion(author.id, id, newest.number + 1, version, look))) {
    throw new Problem("skill_exists");
  }
}

export function listSkillVersions(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, skillId }: Target,
): Promise<Array<SkillVersionSummary>> {
  return enter(database, shared(actor, workspaceId), async (entry) => {
    await existing(entry, skillId);
    return (await entry.records.skills.versions(skillId)).map(toVersionSummary);
  });
}

async function oldVersion({ records }: Records, skillId: string, number: number) {
  const row = await records.skills.version(skillId, number);
  if (!row) {
    throw new Problem("not_found");
  }
  return row;
}

export function readSkillVersion(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, skillId }: Target,
  number: number,
): Promise<SkillVersion> {
  return enter(database, shared(actor, workspaceId), async (entry) =>
    toVersion(entry, skillId, await oldVersion(entry, skillId, number)),
  );
}

export function readSkillFile(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, skillId }: Target,
  number: number,
  path: string,
) {
  return enter(database, shared(actor, workspaceId), async ({ records }) => {
    const bytes = await records.skills.file(skillId, number, path);
    if (!bytes) {
      throw new Problem("not_found");
    }
    return { text: textOf(bytes) };
  });
}

export const zipOf = async (entry: Records, { id, version }: Pick<UsedSkill, "id" | "version">) =>
  writeZip(await folderOf(entry, id, await oldVersion(entry, id, version)));

export function zipSkill(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, skillId }: Target,
  number: number,
) {
  return enter(database, shared(actor, workspaceId), async (entry) => {
    const zip = await zipOf(entry, { id: skillId, version: number });
    return { content: Buffer.from(zip).toString("base64") };
  });
}

/** History only grows: the old folder becomes a new version, with the source it had. */
export async function restore(
  entry: Entry,
  author: Author,
  skillId: string,
  number: number,
  base: number,
) {
  const row = await editable(entry, skillId);
  const old = await oldVersion(entry, skillId, number);
  if (row.archivedAt) {
    throw new Problem("skill_gone");
  }
  if (row.newest.number !== base) {
    throw new Problem("changed_elsewhere");
  }
  const folder = await folderOf(entry, skillId, old);
  const version = versionOf(folder, `Restored version ${number}`, old.source);
  // What waits at the source has to be compared with the restored folder first.
  await saveVersion(entry, author, row, version, { checkedAt: null, latest: null });
}

export function restoreSkill(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, skillId }: Target,
  number: number,
  base: number,
): Promise<Skill> {
  return enter(database, shared(actor, workspaceId), async (entry) => {
    await restore(entry, actor, skillId, number, base);
    return describe(entry, skillId);
  });
}

const placeOf = ({ owner, repo, path }: Pinned) => [owner, repo, path].filter(Boolean).join("/");

/** Copies the version that the person saw, also when there is a newer one by now. */
export function copySkill(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, skillId }: Target,
  { id, name, audience, version: number }: CopySkillInput,
): Promise<Skill> {
  return orRefuse(() =>
    enter(database, shared(actor, workspaceId), async (entry) => {
      const shown = await oldVersion(entry, skillId, number);
      const { source } = shown;
      const from =
        source.kind === "github"
          ? `github.com/${placeOf(source)} at ${source.commit.slice(0, 7)}`
          : `${shown.name}, version ${number}`;
      const folder = { ...(await folderOf(entry, skillId, shown)), name };
      const version = versionOf(folder, `Copied from ${from}`, { kind: "written" });
      await addSkill(entry, actor, id, ownerFor(actor, audience), version);
      return describe(entry, id);
    }),
  );
}

/** Needs `held`. Nothing is deleted, so runs, agents and the history still name it. */
export async function archive({ records }: Records, author: Author, row: SkillRow) {
  if (!row.archivedAt) {
    await records.skills.change(row.id, { archivedAt: new Date() });
    await records.record(author.id, { kind: "skill.archived", detail: { skillId: row.id } });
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

async function unarchive(entry: Entry, actor: Actor, row: SkillRow) {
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
    await entry.records.record(actor.id, { kind: "skill.unarchived", detail: { skillId } });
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
      await entry.records.record(actor.id, { kind: "skill.shared", detail: { skillId } });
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

// Sources

/** A zip becomes what it holds. A folder or a single file is taken as it is. */
function uploaded(files: Array<{ path: string; content: string }>): Array<SkillEntry> {
  const [first] = files;
  return files.length === 1 && first && /\.(?:zip|skill)$/iu.test(first.path)
    ? readZip(bytesOf(first.content)).entries
    : files.map(({ path, content }) => ({ path, mode: 0, bytes: bytesOf(content) }));
}

const facts = ({ files }: SkillFolder) =>
  files
    .map(({ path, bytes, isExecutable, isScript: script }) => ({
      path,
      size: bytes.length,
      isExecutable,
      isScript: script,
    }))
    .toSorted((one, other) => (one.path < other.path ? -1 : 1));

type GitHub = Pick<Runtime, "gitHub">;

async function readSkills(
  { gitHub }: GitHub,
  from: PreviewSkillsInput | InstallSkillsInput["from"],
) {
  if (from.kind === "upload") {
    const entries = uploaded(from.files);
    if (!entries.some(({ path }) => /(?:^|\/)(?:SKILL\.md|plugin\.json)$/u.test(path))) {
      throw new SkillError("There is no SKILL.md in this upload.");
    }
    return { ...listSkills(entries), commit: null, source: null };
  }
  return "link" in from
    ? readGitHub(parseGitHubSource(from.link), undefined, gitHub)
    : readGitHub({ ...from.source, kind: "github" }, from.commit, gitHub);
}

/** Where on GitHub a newer version of a folder or a plugin is looked for. */
const placeOn = ({ kind, owner, repo, ref, path }: GitHubSource) => ({
  kind,
  owner,
  repo,
  ref,
  path,
});

async function findSkills(runtime: Runtime, from: PreviewSkillsInput | InstallSkillsInput["from"]) {
  const found = await readSkills(runtime, from);
  const servers = found.servers.flatMap(({ name, address }) => {
    try {
      return [{ name, address: addressOf(runtime, address).href }];
    } catch {
      found.skipped.push({
        path: "mcp.json · " + name,
        reason: "Use a public HTTPS address without sign-in details.",
      });
      return [];
    }
  });
  return { ...found, servers };
}

type Offered = Extract<
  Awaited<ReturnType<typeof readSkills>>["skills"][number],
  { folder: SkillFolder }
> & { source?: GitHubSource };

interface Chosen {
  id: string;
  base: number | null;
  item: Offered;
}

/** The folder identifies a skill in its plugin, also when a new version changes its name. */
const folderIn = ({ path }: { path: string }) => path.split("/").at(-1) ?? "";

const isAt = (source: Source, { source: place }: Offered) =>
  place !== undefined &&
  source.kind === "github" &&
  source.owner === place.owner &&
  source.repo === place.repo &&
  source.ref === place.ref &&
  source.path === place.path;

/** What this folder already is for one owner: its part of the plugin comes first. */
function installedAs(rows: Array<ListedRow>, item: Offered, plugin: string | null, owner: Owner) {
  const own = rows.filter((row) => isSameOwner(row, owner));
  return (
    own.find(
      (row) =>
        plugin !== null && row.plugin?.name === plugin && row.pluginFolder === folderIn(item),
    ) ?? own.find(({ newest }) => isAt(newest.source, item))
  );
}

async function stateOf(entry: Records, { id, newest }: ListedRow, item: Offered) {
  const { source, number } = newest;
  if (source.kind === "written") {
    return "same";
  }
  // Nobody edits a skill from GitHub, so its own files tell what was installed.
  const hash =
    source.kind === "github"
      ? folderHash(await folderOf(entry, id, await oldVersion(entry, id, number)))
      : source.hash;
  if (hash === item.folder.hash) {
    return "same";
  }
  return isAt(source, item) ? "review" : "changed";
}

const ofServer = ({ agentId }: { agentId: string | null }) => audienceOf({ userId: null, agentId });

/** What is here of a plugin already, and which of that its new version no longer has. */
async function known(
  { plugins }: WorkspaceRecords,
  name: string,
  { skills, servers, skipped, source: place }: Awaited<ReturnType<typeof findSkills>>,
  rows: Array<ListedRow>,
  current: Awaited<ReturnType<WorkspaceRecords["connections"]["servers"]>>,
): Promise<NonNullable<SkillPreview["plugin"]>> {
  const isPart = (row: { plugin: { name: string } | null }) => row.plugin?.name === name;
  const isThere = (server: string) =>
    servers.some((item) => item.name === server) ||
    skipped.some(({ path }) => path === "mcp.json" || path === "mcp.json · " + server);
  const goneSkills = rows.filter(
    (row) =>
      isPart(row) && !row.archivedAt && !skills.some((item) => folderIn(item) === row.pluginFolder),
  );
  const all = await plugins.all();
  const others = all.filter(
    (row) => row.name !== name && place && isDeepStrictEqual(row.source, placeOn(place)),
  );
  return {
    name,
    installed: all
      .filter((row) => row.name === name)
      .map((row) => ({ audience: audienceOf(row), source: row.source })),
    others: others.map((row) => ({ audience: audienceOf(row), name: row.name })),
    gone: [
      ...goneSkills.map((row) => ({
        id: row.id,
        name: row.newest.name,
        kind: "skill" as const,
        audience: audienceOf(row),
      })),
      ...current
        .filter((row) => isPart(row) && !isThere(row.name))
        .map((row) => ({
          id: row.id,
          name: row.name,
          kind: "server" as const,
          audience: ofServer(row),
        })),
    ],
  };
}

/** Runs nothing and stores nothing. Installing reads the same commit again. */
export async function previewSkills(
  runtime: Runtime,
  actor: Actor,
  workspaceId: string,
  input: PreviewSkillsInput,
): Promise<SkillPreview> {
  await enter(runtime.database, { userId: actor.id, workspaceId }, () => Promise.resolve());
  const found = await orRefuse(() => findSkills(runtime, input));
  const { commit, source, skills, skipped, plugin, servers } = found;
  return enter(runtime.database, shared(actor, workspaceId), async ({ records }) => {
    const current = plugin ? await records.connections.servers() : [];
    const agentIds = [null, ...new Set(current.flatMap(({ agentId }) => agentId ?? []))];
    const rows = await records.skills.all();
    const owners = [...new Map(rows.map((row) => [row.userId ?? row.agentId, row])).values()];
    const choices: SkillPreview["skills"] = [];
    for (const item of skills) {
      const installed: SkillPreview["skills"][number]["installed"] = [];
      if ("reason" in item) {
        choices.push({ path: item.path, problem: item.reason, skill: null, installed });
        continue;
      }
      for (const owner of owners) {
        const row = installedAs(rows, item, plugin, owner);
        if (row) {
          installed.push({
            id: row.id,
            audience: audienceOf(row),
            archived: !!row.archivedAt,
            version: row.newest.number,
            plugin: row.plugin?.name ?? null,
            state: await stateOf({ records }, row, item),
          });
        }
      }
      const { name, description, body, warnings, skipped: left } = item.folder;
      const skill = {
        name,
        description,
        body,
        details: detailsOf(item.folder.frontmatter),
        requires: requiredServers(item.folder.frontmatter),
        warnings,
        skipped: left,
        files: facts(item.folder),
      };
      choices.push({ path: item.path, problem: null, skill, installed });
    }
    return {
      plugin: plugin === null ? null : await known(records, plugin, found, rows, current),
      servers: plugin
        ? servers.map((item) => ({
            ...item,
            installed: agentIds.flatMap((agentId) => {
              const known = installedServer(current, { name: plugin, agentId }, item);
              return known ? { ...known, audience: ofServer({ agentId }) } : [];
            }),
          }))
        : [],
      gitHub: commit && source ? { commit, source } : null,
      skipped,
      skills: choices,
    };
  });
}

/** The download comes first. Then one transaction adds the selected components, or none. */
export async function installSkills(
  runtime: Runtime,
  actor: Actor,
  workspaceId: string,
  { from, audience, skills: chosen, servers: selected }: InstallSkillsInput,
): Promise<Array<SkillSummary>> {
  const request = { userId: actor.id, workspaceId };
  const owner = ownerFor(actor, audience);
  const checkAccess = async (entry: Entry) => {
    if (owner.agentId || selected.length > 0) {
      await checkManages(entry, owner.agentId);
    }
  };
  await enter(runtime.database, request, checkAccess);
  const { found, servers, plugin, commit } = await orRefuse(async () => {
    const {
      commit,
      skills,
      servers: offered,
      plugin: name,
      source,
    } = await findSkills(runtime, from);
    const plugin = name && {
      name,
      source: source ? placeOn(source) : ({ kind: "uploaded" } as const),
    };
    const servers = await Promise.all(
      selected.map(async ({ name, base }) => {
        const proposed = offered.find((item) => item.name === name);
        const url = proposed && (await safeAddress(runtime, proposed.address).catch(() => null));
        if (!url || !plugin) {
          throw new SkillError("Check the server " + name + " in mcp.json.");
        }
        return { name, address: url.href, base };
      }),
    );
    const found = chosen.map(({ id, path, base }): Chosen => {
      const item = skills.find((it) => it.path === path);
      if (!item || "reason" in item) {
        throw new SkillError(item ? item.reason : `There is no skill at ${path || "this link"}.`);
      }
      return { id, base, item };
    });
    return { found, servers, plugin, commit };
  });
  found.sort((one, other) => one.item.folder.name.localeCompare(other.item.folder.name));
  return enter(runtime.database, { ...request, lock: plugin ? true : "shared" }, async (entry) => {
    await checkAccess(entry);
    const { skills, plugins, connections } = entry.records;
    const { agentId } = owner;
    const rows = found.length ? await skills.all() : [];
    const save = (of: Owner) => (plugin ? plugins.save(of, plugin.name, plugin.source) : null);
    // Its servers are for everyone, also when its skills are Mine.
    const isMine = owner.userId !== null;
    const ours = servers.length || !isMine ? await save({ userId: null, agentId }) : null;
    if (ours && servers.length) {
      const current = await connections.servers({ agentId });
      const brought = { ...ours, agentId };
      for (const server of servers) {
        await installServer(runtime, entry.records, workspaceId, current, brought, server);
      }
    }
    const record = isMine && found.length ? await save(owner) : ours;
    const ids = new Set<string>();
    for (const { id, base, item } of found) {
      const { folder } = item;
      const part = record ? { pluginId: record.id, pluginFolder: folderIn(item) } : ALONE;
      const source: Source =
        item.source && commit
          ? { ...placeOn(item.source), commit }
          : { kind: "uploaded", hash: record && folder.hash };
      const previous = installedAs(rows, item, record?.name ?? null, owner);
      if (previous) {
        const row = await editable(entry, previous.id);
        await unarchive(entry, actor, row);
        if (record && row.plugin?.id !== record.id) {
          await skills.change(row.id, { part });
        }
        // A newer version at its own source has its own review and Apply action.
        if ((await stateOf(entry, row, item)) === "changed") {
          if (id !== row.id || base !== row.newest.number) {
            throw new Problem("changed_elsewhere");
          }
          await saveVersion(entry, actor, row, versionOf(folder, "Updated from plugin", source));
        }
        ids.add(row.id);
        continue;
      }
      if (base !== null) {
        throw new Problem("changed_elsewhere");
      }
      const version = versionOf(folder, "", source);
      await addSkill(entry, actor, id, owner, version, part);
      ids.add(id);
    }
    // A skill can move here from another plugin that is now empty.
    await plugins.removeEmpty();
    const agents = await entry.records.agents.all();
    return (await skills.all())
      .filter(({ id }) => ids.has(id))
      .map((row) => toSummary(row, agents));
  });
}

/** The folder of an installed skill at one commit, or at the newest one of its branch. */
async function readSource({ gitHub }: GitHub, { owner, repo, ref, path }: Pinned, commit?: string) {
  const place = { kind: "github", owner, repo, ref, path, target: "skill" } as const;
  const found = await readGitHub(place, commit, gitHub);
  const item = found.skills.find((it) => it.path === path);
  if (!item || "reason" in item) {
    throw new SkillError(item?.reason ?? `There is no skill at ${path || "this link"} any more.`);
  }
  return { commit: found.commit, folder: item.folder };
}

/**
 * Compares contents and not commits, because most commits change other folders. The time is saved
 * before the download, so that several people who open the page make one request, and a source that
 * fails is not asked again each time.
 */
export async function checkSkill(
  runtime: Runtime,
  actor: Actor,
  { workspaceId, skillId }: Target,
  isAsked: boolean,
): Promise<Skill> {
  const { database } = runtime;
  const due = await enter(database, shared(actor, workspaceId), async (entry) => {
    const { archivedAt, checkedAt, newest } = await editable(entry, skillId);
    const { source, number } = newest;
    if (source.kind !== "github" || archivedAt) {
      return null;
    }
    if (!isAsked && checkedAt && Date.now() - checkedAt.getTime() < SOURCE_CHECK_MS) {
      return null;
    }
    await entry.records.skills.change(skillId, { checkedAt: new Date() });
    return { source, number, hash: folderHash(await folderOf(entry, skillId, newest)) };
  });
  if (!due) {
    return readSkill(runtime, actor, { workspaceId, skillId });
  }
  const { commit, folder } = await orRefuse(() => readSource(runtime, due.source));
  const latest = due.hash !== folder.hash ? commit : null;
  return enter(database, shared(actor, workspaceId), async (entry) => {
    const { newest } = await editable(entry, skillId);
    if (newest.number === due.number) {
      await entry.records.skills.change(skillId, { latest });
    }
    return describe(entry, skillId);
  });
}

const shownIn = (file: { bytes: Uint8Array; mode: number } | undefined) =>
  file ? { text: textOf(file.bytes), isExecutable: (file.mode & 0o111) !== 0 } : null;

/** The changes between a version and a commit at its source, scripts first. Both never change. */
export async function readSkillUpdate(
  runtime: Runtime,
  actor: Actor,
  { workspaceId, skillId }: Target,
  { base, commit }: ApplySkillUpdateInput,
): Promise<SkillUpdate> {
  const { source, before } = await enter(
    runtime.database,
    shared(actor, workspaceId),
    async (entry) => {
      const { source } = (await existing(entry, skillId)).newest;
      if (source.kind !== "github") {
        throw new Problem("invalid");
      }
      const shown = await oldVersion(entry, skillId, base);
      return { source, before: await folderOf(entry, skillId, shown) };
    },
  );
  const { folder } = await orRefuse(() => readSource(runtime, source, commit));
  const [old, next] = [before, folder].map(
    (it) => new Map(writeFolder(it).map((file) => [file.path, file])),
  );
  const files = changedFiles(before, folder).map((path) => {
    const file = next?.get(path) ?? old?.get(path);
    return {
      path,
      isScript: file !== undefined && isScript(path, file.mode, file.bytes),
      before: shownIn(old?.get(path)),
      after: shownIn(next?.get(path)),
    };
  });
  return {
    files: files.toSorted((one, other) => Number(other.isScript) - Number(one.isScript)),
  };
}

export async function applySkillUpdate(
  runtime: Runtime,
  actor: Actor,
  { workspaceId, skillId }: Target,
  { base, commit }: ApplySkillUpdateInput,
): Promise<Skill> {
  const { database } = runtime;
  const { source: before } = await enter(
    database,
    shared(actor, workspaceId),
    async (entry) => (await editable(entry, skillId)).newest,
  );
  if (before.kind !== "github") {
    throw new Problem("invalid");
  }
  const { folder } = await orRefuse(() => readSource(runtime, before, commit));
  const version = versionOf(folder, "Updated from GitHub", { ...before, commit });
  return enter(database, shared(actor, workspaceId), async (entry) => {
    const row = await editable(entry, skillId);
    const { newest, archivedAt, checkedAt, latest } = row;
    if (archivedAt) {
      throw new Problem("skill_gone");
    }
    if (newest.number !== base) {
      throw new Problem("changed_elsewhere");
    }
    // Another look can have found a later commit than the one on screen.
    const look = { checkedAt, latest: latest === commit ? null : latest };
    await saveVersion(entry, actor, row, version, look);
    return describe(entry, skillId);
  });
}
