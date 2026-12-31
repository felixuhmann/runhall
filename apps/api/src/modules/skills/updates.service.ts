import { textOf } from "@company/shared";
import type { ApplySkillUpdateInput, Skill, SkillUpdate } from "@company/shared";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { enter } from "../../database/gate.ts";
import { Problem } from "../../platform/problem.ts";
import { isScript, SkillError } from "./files.rules.ts";
import { changedFiles, folderHash, writeFolder } from "./folder.rules.ts";
import { SOURCE_CHECK_MS } from "./limits.rules.ts";
import type { GitHub, Pinned, Target } from "./skills.service.ts";
import { shared, editable, readSkill, orRefuse, describe, existing } from "./skills.service.ts";
import { readGitHub } from "./sources.rules.ts";
import { folderOf, oldVersion, versionOf, saveVersion } from "./versions.service.ts";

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
