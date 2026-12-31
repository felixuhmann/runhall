import { SKILL_LIMITS as limits } from "./limits.rules.ts";

export class SkillError extends Error {}

export interface FileEntry {
  path: string;
  bytes: Uint8Array;
  mode: number;
}

export type SkillEntry =
  | FileEntry
  | { path: string; mode: number; size: number; read: () => Uint8Array };

export function fileSize(entry: SkillEntry) {
  const size = "bytes" in entry ? entry.bytes.length : entry.size;
  if (size > limits.fileBytes) {
    throw new SkillError(`${entry.path} has ${size} bytes. The limit is ${limits.fileBytes}.`);
  }
  return size;
}

export function fileBytes(entry: SkillEntry) {
  fileSize(entry);
  return "bytes" in entry ? entry.bytes : entry.read();
}

export function isScript(path: string, mode: number, bytes?: Uint8Array) {
  return (
    (mode & 0o111) !== 0 ||
    (bytes?.[0] === 35 && bytes[1] === 33) ||
    path.startsWith("scripts/") ||
    /\.(?:sh|py|js|mjs|cjs|ts|rb|pl|ps1|bat|cmd|exe)$/iu.test(path)
  );
}

export function skillPath(path: string, limit = limits.path) {
  const clean = path.normalize("NFC");
  if (
    clean.length > limit ||
    !clean.isWellFormed() ||
    /[\\\p{Cc}]/u.test(clean) ||
    clean
      .split("/")
      .some((part) => !part || part.endsWith(".") || part.endsWith(" ") || /^[a-z]:/iu.test(part))
  ) {
    throw new SkillError(
      `Unsafe path “${path}”. Use a relative path of up to ${limit} characters.`,
    );
  }
  return clean;
}

export function checkPaths(entries: Array<{ path: string }>) {
  // The trailing slash puts each file immediately before any paths that use it as a folder.
  const paths = entries.map(({ path }) => path.toLowerCase() + "/").toSorted();
  let previous;
  for (const path of paths) {
    if (previous && path.startsWith(previous)) {
      throw new SkillError(`Conflicting file path “${path.slice(0, -1)}”.`);
    }
    previous = path;
  }
}

const ignored = new Set([".git", "__macosx", ".ds_store", "node_modules"]);

export function skipSkillFile({ path, mode }: SkillEntry) {
  const kind = mode & 0o17_0000;
  if (kind === 0o12_0000) {
    return "Symbolic links cannot be installed.";
  }
  if (kind && kind !== 0o10_0000) {
    return "Only regular files can be installed.";
  }
  const part = path.split("/").find((name) => ignored.has(name.toLowerCase()));
  return part && `Ignored ${part}.`;
}
