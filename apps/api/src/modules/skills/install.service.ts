import { isDeepStrictEqual } from "node:util";
import type {
  Audience,
  InstallSkillsInput,
  PreviewSkillsInput,
  SkillPreview,
  SkillSummary,
} from "@company/shared";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { enter } from "../../database/gate.ts";
import type { Entry } from "../../database/gate.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { Problem } from "../../platform/problem.ts";
import {
  checkManages,
  installedServer,
  installServer,
} from "../connections/connections.service.ts";
import { addressOf, safeAddress } from "../connections/oauth.client.ts";
import { addSkill } from "./change.service.ts";
import { SkillError } from "./files.rules.ts";
import type { SkillEntry } from "./files.rules.ts";
import { folderHash } from "./folder.rules.ts";
import type { SkillFolder } from "./folder.rules.ts";
import { readGitHub } from "./github.client.ts";
import { requiredServers } from "./markdown.rules.ts";
import type { Owner } from "./skills.repository.ts";
import { ALONE } from "./skills.rules.ts";
import type { GitHub, Source, ListedRow, Records } from "./skills.service.ts";
import {
  isSameOwner,
  orRefuse,
  shared,
  detailsOf,
  ownerFor,
  editable,
  unarchive,
  toSummary,
} from "./skills.service.ts";
import type { GitHubSource } from "./sources.rules.ts";
import { listSkills, parseGitHubSource } from "./sources.rules.ts";
import { bytesOf, folderOf, oldVersion, saveVersion, versionOf } from "./versions.service.ts";
import { readZip } from "./zip.rules.ts";

const audienceOf = ({ userId, agentId }: Owner): Audience =>
  agentId ? { kind: "agent", agentId } : { kind: userId ? "mine" : "team" };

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

type Found = Awaited<ReturnType<typeof findSkills>>;
type Offered = Extract<Found["skills"][number], { folder: SkillFolder }> & {
  source?: GitHubSource;
};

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
  { skills, servers, skipped, source: place }: Found,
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

type Choice = SkillPreview["skills"][number];

/** What someone can choose, and what is here of it already for each owner. */
async function toChoice(
  entry: Records,
  item: Found["skills"][number],
  plugin: string | null,
  rows: Array<ListedRow>,
  owners: Array<Owner>,
): Promise<Choice> {
  const installed: Choice["installed"] = [];
  if ("reason" in item) {
    return { path: item.path, problem: item.reason, skill: null, installed };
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
        state: await stateOf(entry, row, item),
      });
    }
  }
  const { name, description, body, warnings, skipped, frontmatter } = item.folder;
  const skill = {
    name,
    description,
    body,
    details: detailsOf(frontmatter),
    requires: requiredServers(frontmatter),
    warnings,
    skipped,
    files: facts(item.folder),
  };
  return { path: item.path, problem: null, skill, installed };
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
  const { commit, source, skipped, plugin, servers } = found;
  return enter(runtime.database, shared(actor, workspaceId), async ({ records }) => {
    const current = plugin ? await records.connections.servers() : [];
    const agentIds = [null, ...new Set(current.flatMap(({ agentId }) => agentId ?? []))];
    const rows = await records.skills.all();
    const owners = [...new Map(rows.map((row) => [row.userId ?? row.agentId, row])).values()];
    const skills: Array<Choice> = [];
    for (const item of found.skills) {
      skills.push(await toChoice({ records }, item, plugin, rows, owners));
    }
    return {
      plugin: plugin === null ? null : await known(records, plugin, found, rows, current),
      servers: plugin
        ? servers.map((item) => ({
            ...item,
            installed: agentIds.flatMap((agentId) => {
              const server = installedServer(current, { name: plugin, agentId }, item);
              return server ? { ...server, audience: ofServer({ agentId }) } : [];
            }),
          }))
        : [],
      gitHub: commit && source ? { commit, source } : null,
      skipped,
      skills,
    };
  });
}

/** The parts that someone chose, read once more from the source of the preview. */
async function readChosen(
  runtime: Runtime,
  { from, skills: chosen, servers: selected }: InstallSkillsInput,
) {
  const {
    commit,
    skills,
    servers: offered,
    plugin: name,
    source,
  } = await findSkills(runtime, from);
  const plugin = name
    ? { name, source: source ? placeOn(source) : ({ kind: "uploaded" } as const) }
    : null;
  const servers = await Promise.all(
    selected.map(async ({ name: wanted, base }) => {
      const proposed = offered.find((item) => item.name === wanted);
      const url = proposed && (await safeAddress(runtime, proposed.address).catch(() => null));
      if (!url || !plugin) {
        throw new SkillError("Check the server " + wanted + " in mcp.json.");
      }
      return { name: wanted, address: url.href, base };
    }),
  );
  const parts = chosen.map(({ id, path, base }): Chosen => {
    const item = skills.find((it) => it.path === path);
    if (!item || "reason" in item) {
      throw new SkillError(item ? item.reason : `There is no skill at ${path || "this link"}.`);
    }
    return { id, base, item };
  });
  return {
    skills: parts.toSorted((one, other) =>
      one.item.folder.name.localeCompare(other.item.folder.name),
    ),
    servers,
    plugin,
    commit,
  };
}
type Bundle = Awaited<ReturnType<typeof readChosen>>;

/** Saves the plugin with its servers. Gives the record that its skills belong to, if there is one. */
async function savePlugin(
  runtime: Runtime,
  records: WorkspaceRecords,
  workspaceId: string,
  owner: Owner,
  { plugin, servers, skills }: Bundle,
) {
  if (!plugin) {
    return null;
  }
  const { plugins, connections } = records;
  const save = (of: Owner) => plugins.save(of, plugin.name, plugin.source);
  const { agentId } = owner;
  // Its servers are for everyone, also when its skills are Mine.
  const isMine = owner.userId !== null;
  const ours = servers.length || !isMine ? await save({ userId: null, agentId }) : null;
  if (ours && servers.length) {
    const current = await connections.servers({ agentId });
    for (const server of servers) {
      await installServer(runtime, records, workspaceId, current, { ...ours, agentId }, server);
    }
  }
  return isMine && skills.length ? save(owner) : ours;
}

interface Destination {
  owner: Owner;
  /** The plugin that brings the skill. */
  record: Awaited<ReturnType<typeof savePlugin>>;
  commit: string | null;
  rows: Array<ListedRow>;
}

/** Adds the skill, or brings the one that is here already up to date. Gives its ID. */
async function installSkill(
  entry: Entry,
  actor: Actor,
  { owner, record, commit, rows }: Destination,
  { id, base, item }: Chosen,
): Promise<string> {
  const { folder } = item;
  const part = record ? { pluginId: record.id, pluginFolder: folderIn(item) } : ALONE;
  const source: Source =
    item.source && commit
      ? { ...placeOn(item.source), commit }
      : { kind: "uploaded", hash: record && folder.hash };
  const previous = installedAs(rows, item, record?.name ?? null, owner);
  if (!previous) {
    if (base !== null) {
      throw new Problem("changed_elsewhere");
    }
    await addSkill(entry, actor, id, owner, versionOf(folder, "", source), part);
    return id;
  }
  const row = await editable(entry, previous.id);
  await unarchive(entry, actor, row);
  if (record && row.plugin?.id !== record.id) {
    await entry.records.skills.change(row.id, { part });
  }
  // A newer version at its own source has its own review and Apply action.
  if ((await stateOf(entry, row, item)) === "changed") {
    if (id !== row.id || base !== row.newest.number) {
      throw new Problem("changed_elsewhere");
    }
    await saveVersion(entry, actor, row, versionOf(folder, "Updated from plugin", source));
  }
  return row.id;
}

/** The download comes first. Then one transaction adds the selected components, or none. */
export async function installSkills(
  runtime: Runtime,
  actor: Actor,
  workspaceId: string,
  input: InstallSkillsInput,
): Promise<Array<SkillSummary>> {
  const request = { userId: actor.id, workspaceId };
  const owner = ownerFor(actor, input.audience);
  const checkAccess = async (entry: Entry) => {
    if (owner.agentId || input.servers.length > 0) {
      await checkManages(entry, owner.agentId);
    }
  };
  await enter(runtime.database, request, checkAccess);
  const bundle = await orRefuse(() => readChosen(runtime, input));
  const lock = bundle.plugin ? true : "shared";
  return enter(runtime.database, { ...request, lock }, async (entry) => {
    await checkAccess(entry);
    const { skills, plugins, agents } = entry.records;
    const rows = bundle.skills.length ? await skills.all() : [];
    const record = await savePlugin(runtime, entry.records, workspaceId, owner, bundle);
    const ids = new Set<string>();
    for (const chosen of bundle.skills) {
      const destination = { owner, record, commit: bundle.commit, rows };
      ids.add(await installSkill(entry, actor, destination, chosen));
    }
    // A skill can move here from another plugin that is now empty.
    await plugins.removeEmpty();
    const everyAgent = await agents.all();
    return (await skills.all())
      .filter(({ id }) => ids.has(id))
      .map((row) => toSummary(row, everyAgent));
  });
}
