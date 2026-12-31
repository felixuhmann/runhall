import { isDeepStrictEqual } from "node:util";
import type { CopySkillInput, CreateSkillInput, SaveSkillInput, Skill } from "@company/shared";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { enter } from "../../database/gate.ts";
import type { Entry } from "../../database/gate.ts";
import { Problem } from "../../platform/problem.ts";
import { checkManages } from "../connections/connections.service.ts";
import { SkillError } from "./files.rules.ts";
import { changedFiles } from "./folder.rules.ts";
import { checkWritten, frontmatterFields } from "./markdown.rules.ts";
import type { NewVersion, Owner } from "./skills.repository.ts";
import { ALONE } from "./skills.rules.ts";
import {
  checkName,
  isSameOwner,
  orRefuse,
  ownerFor,
  describe,
  shared,
  editable,
} from "./skills.service.ts";
import type { Target, Pinned } from "./skills.service.ts";
import { oldVersion, folderOf, bytesOf, versionOf, saveVersion } from "./versions.service.ts";

/**
 * Adds a skill with a stable ID. A repeat finds what the first request added, and
 * one that says something else is refused, so that nobody takes it for saved.
 */
export async function addSkill(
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
