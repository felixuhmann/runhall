import { checkPaths, SkillError, skillPath, skipSkillFile } from "./files.rules.ts";
import type { SkillEntry } from "./files.rules.ts";
import { readFolder } from "./folder.rules.ts";
import type { SkillFolder } from "./folder.rules.ts";
import { SKILL_LIMITS as limits } from "./limits.rules.ts";
import { pluginRoot, pluginServers, skipHooks } from "./plugin.rules.ts";
import type { PluginRoot, Skipped } from "./plugin.rules.ts";

export const commitId = /^[a-f0-9]{40}$/iu;
const invalidLink = () =>
  new SkillError("Use a public GitHub repository, branch, tag, commit, folder or file link.");

export interface GitHubSource {
  kind: "github";
  owner: string;
  repo: string;
  ref: string;
  path: string;
  target: "tree" | "blob" | "skill";
}

const isRepository = (owner: string, repo: string) =>
  /^[a-z0-9-]+$/iu.test(owner) && /^[a-z0-9._-]+$/iu.test(repo) && repo !== "." && repo !== "..";

/** Which revision and folder an address names behind the repository. Null when it names none. */
function placeIn(
  kind: string,
  revision: string,
  rest: Array<string>,
): Partial<GitHubSource> | null {
  const ref = skillPath(decodeURIComponent(revision));
  const path = rest.length ? skillPath(decodeURIComponent(rest.join("/"))) : "";
  if (kind === "releases" && revision === "tag" && path) {
    return { ref: path };
  }
  if (kind === "commit" && commitId.test(ref) && !path) {
    return { ref };
  }
  return kind === "tree" || (kind === "blob" && path) ? { ref, path, target: kind } : null;
}

export function parseGitHubSource(input: string): GitHubSource {
  const link = input.trim();
  const address = /^(?:https:\/\/)?github\.com\//iu;
  const full = address.test(link);
  const [owner, repository, kind, revision, ...rest] =
    link.replace(address, "").split(/[?#]/u, 1)[0]?.replace(/\/$/u, "").split("/") ?? [];
  const repo = repository?.replace(/\.git$/iu, "");
  if (!owner || !repo || !isRepository(owner, repo)) {
    throw invalidLink();
  }
  const base: GitHubSource = { kind: "github", owner, repo, ref: "HEAD", path: "", target: "tree" };
  if (kind === undefined) {
    return base;
  }
  if (!full || !revision) {
    throw invalidLink();
  }
  let place;
  try {
    place = placeIn(kind, revision, rest);
  } catch {
    throw invalidLink();
  }
  if (!place) {
    throw invalidLink();
  }
  return { ...base, ...place };
}

type Candidate = { path: string; folder: SkillFolder } | { path: string; reason: string };

export function selectFiles(entries: Array<SkillEntry>, prefix: string) {
  const selected = [];
  for (const entry of entries) {
    if (entry.path.startsWith(prefix)) {
      selected.push({ ...entry, path: entry.path.slice(prefix.length) });
    }
  }
  return selected;
}

/** What Runhall can use, with its checked paths, and why it leaves out the rest. */
function visibleIn(entries: Array<SkillEntry>) {
  const skipped: Array<Skipped> = [];
  const visible: Array<SkillEntry> = [];
  for (const entry of entries) {
    const path = skillPath(entry.path);
    const reason = skipSkillFile(entry);
    if (reason) {
      skipped.push({ path, reason });
    } else {
      visible.push({ ...entry, path });
    }
  }
  checkPaths(visible);
  return { visible, skipped };
}

/** The folders with a skill, without those inside another one. */
function skillFolders(entries: Array<SkillEntry>, root: PluginRoot | null, exact: boolean) {
  const folders = entries.flatMap(({ path }) => {
    const isSkill = path === "SKILL.md" || (!exact && path.endsWith("/SKILL.md"));
    const isOffered =
      root === null || /^skills\/[^/]+\/SKILL\.md$/u.test(path.slice(root.prefix.length));
    return isSkill && isOffered ? [path.slice(0, -"SKILL.md".length)] : [];
  });
  const outer: Array<string> = [];
  for (const folder of folders.toSorted()) {
    if (outer.some((it) => folder.startsWith(it))) {
      continue;
    }
    outer.push(folder);
    if (outer.length > limits.skills) {
      throw new SkillError(`One link can list at most ${limits.skills} skills. Choose a folder.`);
    }
    if (folder.split("/").length - 1 > limits.depth) {
      throw new SkillError(`Choose a folder within ${limits.depth} levels of a skill.`);
    }
  }
  return outer;
}

function candidateAt(entries: Array<SkillEntry>, folder: string, path: string): Candidate {
  try {
    return { path, folder: readFolder(selectFiles(entries, folder), path.split("/").at(-1)) };
  } catch (error) {
    if (!(error instanceof SkillError)) {
      throw error;
    }
    return { path, reason: error.message };
  }
}

/** A nested SKILL.md belongs to the outer skill. A plugin only exposes skills one level below skills/. */
export function listSkills(entries: Array<SkillEntry>, path?: string, exact = false) {
  const { visible, skipped } = visibleIn(entries);
  const prefix = path ? path + "/" : "";
  const selected = selectFiles(visible, prefix);
  const root = exact ? null : pluginRoot(selected, skipped);
  const skills: Array<Candidate> = [];
  const hashes = new Set<string>();
  for (const folder of skillFolders(selected, root, exact)) {
    // The top folder of a release zip changes with each version. GitHub needs the repository path.
    const location = (
      path === undefined && root ? folder.slice(root.prefix.length) : prefix + folder
    ).slice(0, -1);
    const found = candidateAt(selected, folder, location);
    if ("reason" in found) {
      skills.push(found);
    } else if (!hashes.has(found.folder.hash)) {
      hashes.add(found.folder.hash);
      skills.push(found);
    }
  }
  if (!skills.length && !root) {
    throw new SkillError(`There is no skill at ${path || "this link"}.`);
  }
  const servers = root ? pluginServers(selected, root, skipped) : [];
  if (root) {
    skipHooks(selected, root, skipped);
  }
  if (!skills.length && !servers.length && !skipped.length) {
    throw new SkillError("This plugin has no skills or MCP servers.");
  }
  return { skills, skipped, plugin: root?.name ?? null, servers };
}
