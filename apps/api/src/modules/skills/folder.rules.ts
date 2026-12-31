import { createHash } from "node:crypto";
import type { FileEntry, SkillEntry } from "./files.rules.ts";
import {
  SkillError,
  skillPath,
  skipSkillFile,
  fileSize,
  checkPaths,
  fileBytes,
  isScript,
} from "./files.rules.ts";
import { SKILL_LIMITS as limits } from "./limits.rules.ts";
import type { Skill } from "./markdown.rules.ts";
import { markdownOf, readMarkdown, nameFrom } from "./markdown.rules.ts";

/** The whole folder with its `SKILL.md`. Nothing over a limit or with an unsafe path gets through. */
export function writeFolder({ files, ...markdown }: Skill): Array<FileEntry> {
  if (files.some(({ path }) => path.toLowerCase() === "skill.md")) {
    throw new SkillError("SKILL.md holds the instructions. Write them in their own field.");
  }
  const text = markdownOf(markdown);
  readMarkdown(text);
  return checkedEntries([
    { path: "SKILL.md", bytes: Buffer.from(text), mode: 0o644 },
    ...files.map(({ path, bytes, isExecutable }) => ({
      path,
      bytes,
      mode: isExecutable ? 0o755 : 0o644,
    })),
  ]);
}

type Skipped = { path: string; reason: string };

function checkedEntries<T extends SkillEntry>(entries: Array<T>, skipped?: Array<Skipped>) {
  const kept: Array<T> = [];
  let size = 0;
  for (const entry of entries) {
    const path = skillPath(entry.path);
    const reason = skipSkillFile(entry);
    if (reason) {
      if (!skipped) {
        throw new SkillError(path + " was refused. " + reason);
      }
      skipped.push({ path, reason });
      continue;
    }
    size += fileSize(entry);
    kept.push({ ...entry, path });
  }
  if (kept.length > limits.files) {
    throw new SkillError(`Found ${kept.length} files. The limit is ${limits.files}.`);
  }
  if (size > limits.folderBytes) {
    throw new SkillError(`The folder has ${size} bytes. The limit is ${limits.folderBytes}.`);
  }
  checkPaths(kept);
  return kept;
}

function fingerprints(skill: Skill) {
  return new Map(
    writeFolder(skill).map(({ path, bytes, mode }) => [
      path,
      mode + ":" + createHash("sha256").update(bytes).digest("hex"),
    ]),
  );
}

/** The paths of what differs, in contents or in whether it can be executed. */
export function changedFiles(before: Skill, after: Skill) {
  const old = fingerprints(before);
  const next = fingerprints(after);
  return [...new Set([...old.keys(), ...next.keys()])]
    .filter((path) => old.get(path) !== next.get(path))
    .toSorted();
}

export function readFolder(entries: Array<SkillEntry>, name?: string) {
  const skipped: Array<Skipped> = [];
  const kept = checkedEntries(entries, skipped);
  const first = kept[0]?.path.split("/")[0];
  const prefix =
    first && kept.every((entry) => entry.path.startsWith(first + "/")) ? first + "/" : "";
  const files = [];
  let markdown: Uint8Array | undefined;
  for (const entry of kept) {
    const path = entry.path.slice(prefix.length);
    const bytes = fileBytes(entry);
    if (path === "SKILL.md") {
      markdown = bytes;
    } else {
      files.push({
        path,
        bytes,
        isExecutable: (entry.mode & 0o111) !== 0,
        isScript: isScript(path, entry.mode, bytes),
      });
    }
  }
  if (!markdown) {
    throw new SkillError("The folder needs a file named SKILL.md.");
  }
  let text;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(markdown);
  } catch {
    throw new SkillError("Save SKILL.md as UTF-8.");
  }
  const warnings: Array<string> = [];
  const skill = readMarkdown(text, warnings);
  const folderName = prefix ? first : name;
  if (folderName && nameFrom(folderName) !== skill.name) {
    warnings.push(`The folder “${folderName}” has a different name from “${skill.name}”.`);
  }
  const folder = { ...skill, files };
  return { ...folder, skipped, warnings, hash: folderHash(folder) };
}

export function folderHash(folder: Skill) {
  const hash = createHash("sha256");
  const hashes = [...fingerprints(folder)].toSorted(([a], [b]) => (a < b ? -1 : 1));
  hash.update(JSON.stringify(hashes));
  return hash.digest("hex");
}

export type SkillFolder = ReturnType<typeof readFolder>;
