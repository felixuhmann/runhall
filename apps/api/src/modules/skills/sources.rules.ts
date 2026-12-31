import { serverAddress } from "@company/shared";
import { guardedFetch } from "guarded-fetch";
import { z } from "zod";
import { checkPaths, fileBytes, SkillError, skillPath, skipSkillFile } from "./files.rules.ts";
import type { SkillEntry } from "./files.rules.ts";
import { readFolder } from "./folder.rules.ts";
import type { SkillFolder } from "./folder.rules.ts";
import { SKILL_LIMITS as limits } from "./limits.rules.ts";
import { readZip } from "./zip.rules.ts";

const commitId = /^[a-f0-9]{40}$/iu;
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

export function parseGitHubSource(input: string): GitHubSource {
  const link = input.trim();
  const address = /^(?:https:\/\/)?github\.com\//iu;
  const full = address.test(link);
  const [owner, repository, kind, revision, ...rest] =
    link.replace(address, "").split(/[?#]/u, 1)[0]?.replace(/\/$/u, "").split("/") ?? [];
  const repo = repository?.replace(/\.git$/iu, "");
  if (
    !owner ||
    !/^[a-z0-9-]+$/iu.test(owner) ||
    !repo ||
    !/^[a-z0-9._-]+$/iu.test(repo) ||
    repo === "." ||
    repo === ".."
  ) {
    throw invalidLink();
  }
  const base: GitHubSource = { kind: "github", owner, repo, ref: "HEAD", path: "", target: "tree" };
  if (kind === undefined) {
    return base;
  }
  if (!full || !revision) {
    throw invalidLink();
  }
  try {
    const ref = skillPath(decodeURIComponent(revision));
    const path = rest.length ? skillPath(decodeURIComponent(rest.join("/"))) : "";
    if (kind === "releases" && revision === "tag" && path) {
      return { ...base, ref: path };
    }
    if (kind === "commit" && commitId.test(ref) && !path) {
      return { ...base, ref };
    }
    if (kind === "tree" || (kind === "blob" && path)) {
      return { ...base, ref, path, target: kind };
    }
  } catch {
    throw invalidLink();
  }
  throw invalidLink();
}

const plugin = z.looseObject({
  $schema: z
    .string()
    .regex(/^https:\/\/agent-plugins\.org\/schemas\/[^/]+\/plugin\.schema\.json$/u),
  name: z
    .string()
    .max(64)
    .regex(/^(?!.*(?:--|\.\.))[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/u),
});

function pluginRoot(entries: Array<SkillEntry>, skipped: Array<{ path: string; reason: string }>) {
  const first = entries[0]?.path.split("/")[0];
  const prefix =
    first && entries.every(({ path }) => path.startsWith(first + "/")) ? first + "/" : "";
  const manifest = entries.find(({ path }) => path === prefix + "plugin.json");
  if (!manifest) {
    return null;
  }
  const bytes = fileBytes(manifest);
  let parsed;
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    parsed = plugin.parse(JSON.parse(text));
    for (const key of Object.keys(parsed)) {
      if (
        ![
          "$schema",
          "name",
          "displayName",
          "version",
          "description",
          "author",
          "license",
          "homepage",
          "repository",
          "privacyPolicyUrl",
          "termsOfServiceUrl",
          "keywords",
        ].includes(key)
      ) {
        skipped.push({
          path: "plugin.json · " + key,
          reason: "Runhall only uses skills and MCP servers.",
        });
      }
    }
  } catch {
    throw new SkillError("Check the name, schema and JSON in plugin.json.");
  }
  const version = parsed.$schema.split("/")[4];
  if (version !== "1.0.0" && version !== "1.1.0") {
    throw new SkillError(
      `Plugin version ${version ?? "unknown"} is not supported. Link to its skills/ folder instead.`,
    );
  }
  return { prefix, name: parsed.name, version };
}

const serverEntry = z.strictObject({
  type: z.literal("streamable-http"),
  url: z
    .url()
    .refine((value) => !/[\s$\\{}]/u.test(value))
    .pipe(serverAddress),
});

function whyNot(value: unknown) {
  const { type, headers, url } = z
    .object({ type: z.unknown(), headers: z.unknown(), url: z.unknown() })
    .partial()
    .catch({})
    .parse(value);
  if (type === "stdio") {
    return "It runs as a local program. Runhall connects only to servers with an address.";
  }
  if (type !== "streamable-http") {
    return "Runhall connects only to Streamable HTTP servers.";
  }
  if (headers !== undefined) {
    return "It comes with fixed headers. Add it by hand under MCP servers and enter them there.";
  }
  const tooLong = serverAddress.safeParse(url).error?.issues.find(({ code }) => code === "too_big");
  return tooLong?.message ?? "Use a server URL without extra fields.";
}

/** Each kind of event that would start a program. */
function skipHooks(
  entries: Array<SkillEntry>,
  { prefix }: NonNullable<ReturnType<typeof pluginRoot>>,
  skipped: Array<{ path: string; reason: string }>,
) {
  const file = entries.find(({ path }) => path === prefix + "hooks.json");
  if (!file) {
    return;
  }
  let events: Array<string> = [];
  try {
    const text = new TextDecoder().decode(fileBytes(file));
    events = Object.keys(z.object({ hooks: z.looseObject({}) }).parse(JSON.parse(text)).hooks);
  } catch {
    // Nothing here runs, so it only has to be named.
  }
  const paths = events.length ? events.map((event) => "hooks.json · " + event) : ["hooks.json"];
  skipped.push(...paths.map((path) => ({ path, reason: "Runhall does not run hooks." })));
}

function pluginServers(
  entries: Array<SkillEntry>,
  root: NonNullable<ReturnType<typeof pluginRoot>>,
  skipped: Array<{ path: string; reason: string }>,
) {
  const servers = [];
  const manifest = entries.find(({ path }) => path === root.prefix + "mcp.json");
  if (!manifest) {
    return [];
  }
  let items;
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(fileBytes(manifest));
    const parsed = z
      .strictObject({
        $schema: z.literal(`https://agent-plugins.org/schemas/${root.version}/mcp.schema.json`),
        mcpServers: z.record(z.string(), z.unknown()),
      })
      .parse(JSON.parse(text));
    items = Object.entries(parsed.mcpServers);
  } catch {
    skipped.push({ path: "mcp.json", reason: "Check the schema and server list." });
    return [];
  }
  for (const [name, value] of items) {
    const item = serverEntry.safeParse(value).data;
    const path = "mcp.json · " + name;
    if (!/^[a-zA-Z0-9._-]{1,80}$/u.test(name)) {
      skipped.push({
        path,
        reason: "Use up to 80 letters, numbers, dots, underscores or hyphens in a server name.",
      });
    } else if (!item) {
      skipped.push({ path, reason: whyNot(value) });
    } else if (servers.length >= 20) {
      skipped.push({ path, reason: "A plugin can add up to 20 servers." });
    } else {
      servers.push({ name, address: item.url });
    }
  }
  return servers;
}

type Candidate = { path: string; folder: SkillFolder } | { path: string; reason: string };

function selectFiles(entries: Array<SkillEntry>, prefix: string) {
  const selected = [];
  for (const entry of entries) {
    if (entry.path.startsWith(prefix)) {
      selected.push({ ...entry, path: entry.path.slice(prefix.length) });
    }
  }
  return selected;
}

/** A nested SKILL.md belongs to the outer skill. A plugin only exposes skills one level below skills/. */
export function listSkills(entries: Array<SkillEntry>, path?: string, exact = false) {
  const skipped = [];
  const visible = [];
  for (const entry of entries) {
    const name = skillPath(entry.path);
    const reason = skipSkillFile(entry);
    if (reason) {
      skipped.push({ path: name, reason });
    } else {
      visible.push({ ...entry, path: name });
    }
  }
  checkPaths(visible);
  const prefix = path ? path + "/" : "";
  const selected = selectFiles(visible, prefix);
  const root = exact ? null : pluginRoot(selected, skipped);
  const folders = [];
  for (const entry of selected) {
    if (entry.path !== "SKILL.md" && (exact || !entry.path.endsWith("/SKILL.md"))) {
      continue;
    }
    if (
      root !== null &&
      !/^skills\/[^/]+\/SKILL\.md$/u.test(entry.path.slice(root.prefix.length))
    ) {
      continue;
    }
    folders.push(entry.path.slice(0, -"SKILL.md".length));
  }
  const skills: Array<Candidate> = [];
  const hashes = new Set<string>();
  const roots: Array<string> = [];
  for (const folder of folders.toSorted()) {
    if (roots.some((outer) => folder.startsWith(outer))) {
      continue;
    }
    roots.push(folder);
    if (roots.length > limits.skills) {
      throw new SkillError(`One link can list at most ${limits.skills} skills. Choose a folder.`);
    }
    if (folder.split("/").length - 1 > limits.depth) {
      throw new SkillError(`Choose a folder within ${limits.depth} levels of a skill.`);
    }
    // The top folder of a release zip changes with each version. GitHub needs the repository path.
    const location = (
      path === undefined && root ? folder.slice(root.prefix.length) : prefix + folder
    ).slice(0, -1);
    try {
      const skill = readFolder(selectFiles(selected, folder), location.split("/").at(-1));
      if (!hashes.has(skill.hash)) {
        hashes.add(skill.hash);
        skills.push({ path: location, folder: skill });
      }
    } catch (error) {
      if (!(error instanceof SkillError)) {
        throw error;
      }
      skills.push({ path: location, reason: error.message });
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

async function download(response: Response) {
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    if (response.status === 404) {
      return null;
    }
    if (response.status === 429 || response.status === 403) {
      const seconds = Number(response.headers.get("retry-after"));
      const minutes = seconds > 0 ? Math.ceil(seconds / 60) : limits.retryMinutes;
      throw new SkillError(`GitHub is limiting downloads. Try again in ${minutes} minutes.`);
    }
    throw new SkillError("GitHub could not send this repository. Try again later.");
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > limits.downloadBytes) {
      throw new SkillError(
        `This repository is larger than ${limits.downloadBytes / 1_000_000} MB. Upload the skill folder instead.`,
      );
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, size);
}

async function fetchArchive(
  source: GitHubSource,
  commit: string | undefined,
  send: typeof guardedFetch,
) {
  let { ref, path } = source;
  const parts = path.split("/");
  for (let attempt = 0; attempt < limits.refAttempts; attempt++) {
    const revision = commit ?? ref;
    const url = `https://codeload.github.com/${source.owner}/${source.repo}/zip/${revision.split("/").map(encodeURIComponent).join("/")}`;
    let bytes;
    try {
      const response = await send(url, {
        allowedHosts: ["codeload.github.com"],
        httpsOnly: true,
        redirect: "error",
        signal: AbortSignal.timeout(limits.downloadMs),
      });
      bytes = await download(response);
    } catch (error) {
      if (error instanceof SkillError) {
        throw error;
      }
      throw new SkillError("Could not download the repository from GitHub. Try again.");
    }
    if (bytes) {
      const { comment, entries } = readZip(bytes);
      if (
        !commitId.test(comment) ||
        (commitId.test(revision) && comment !== revision.toLowerCase())
      ) {
        throw new SkillError("GitHub did not return the expected commit.");
      }
      const folder = entries[0]?.path.split("/")[0];
      if (!folder || !entries.every(({ path }) => path.startsWith(folder + "/"))) {
        throw new SkillError("GitHub did not return a repository folder.");
      }
      return {
        commit: comment,
        entries: selectFiles(entries, folder + "/"),
        source: { ...source, ref, path },
      };
    }
    // A branch can contain slashes. Only an unresolved link can shift a path component into the ref.
    if (
      commit ||
      commitId.test(ref) ||
      source.target === "skill" ||
      !path ||
      (source.target === "blob" && parts.length === 1)
    ) {
      break;
    }
    ref += "/" + (parts.shift() ?? "");
    path = parts.join("/");
  }
  throw new SkillError("There is no public repository or branch at this link.");
}

function containingSkill(entries: Array<SkillEntry>, path: string) {
  const paths = new Set<string>();
  for (const entry of entries) {
    if (!skipSkillFile(entry)) {
      paths.add(entry.path);
    }
  }
  if (!paths.has(path)) {
    throw new SkillError(`There is no file named ${path} at this link.`);
  }
  const parts = path.split("/");
  while (parts.length) {
    parts.pop();
    const prefix = parts.length ? parts.join("/") + "/" : "";
    if (paths.has(prefix + "SKILL.md")) {
      return parts.join("/");
    }
  }
  throw new SkillError(`The file ${path} is outside a skill folder.`);
}

/** Omit commit to preview a branch. Save the chosen skill's resolved source for install and updates. */
export async function readGitHub(link: GitHubSource, commit?: string, send = guardedFetch) {
  if (commit !== undefined && !commitId.test(commit)) {
    throw new SkillError("Choose the commit from the preview.");
  }
  const archive = await fetchArchive(link, commit, send);
  const { source, entries } = archive;
  if (source.target === "blob") {
    source.path = containingSkill(entries, source.path);
    source.target = "skill";
  }
  const { skills, skipped, plugin, servers } = listSkills(
    entries,
    source.path,
    source.target === "skill",
  );
  const choices = skills.map((item) => ({
    ...item,
    source: { ...source, path: item.path, target: "skill" as const },
  }));
  return {
    commit: archive.commit,
    source: choices.find((item) => item.path === source.path)?.source ?? source,
    skills: choices,
    plugin,
    servers,
    skipped,
  };
}
