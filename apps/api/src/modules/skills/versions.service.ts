import { textOf } from "@company/shared";
import type { Skill, SkillVersion, SkillVersionSummary } from "@company/shared";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { enter } from "../../database/gate.ts";
import type { Entry } from "../../database/gate.ts";
import { Problem } from "../../platform/problem.ts";
import { writeFolder } from "./folder.rules.ts";
import { frontmatterFields } from "./markdown.rules.ts";
import type { Skill as Folder } from "./markdown.rules.ts";
import type { NewVersion } from "./skills.repository.ts";
import type { UsedSkill } from "./skills.schemas.ts";
import type { Source, Records, VersionRow, Author, SkillRow, Target } from "./skills.service.ts";
import {
  checkName,
  shared,
  existing,
  toVersionSummary,
  toVersion,
  editable,
  describe,
} from "./skills.service.ts";
import { writeZip } from "./zip.rules.ts";

export const bytesOf = (content: string) => Buffer.from(content, "base64");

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
    files: await records.skillFiles.contents(skillId, row.number),
  };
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

export async function oldVersion({ records }: Records, skillId: string, number: number) {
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
    const bytes = await records.skillFiles.find(skillId, number, path);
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
