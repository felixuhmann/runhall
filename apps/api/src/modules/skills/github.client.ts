import { guardedFetch } from "guarded-fetch";
import { SkillError, skipSkillFile } from "./files.rules.ts";
import type { SkillEntry } from "./files.rules.ts";
import { SKILL_LIMITS as limits } from "./limits.rules.ts";
import type { GitHubSource } from "./sources.rules.ts";
import { commitId, selectFiles, listSkills } from "./sources.rules.ts";
import { readZip } from "./zip.rules.ts";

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
