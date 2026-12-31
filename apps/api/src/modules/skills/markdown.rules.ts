import { createHash } from "node:crypto";
import { parse, stringify } from "yaml";
import { z } from "zod";
import { SKILL_LIMITS as limits } from "../runs/limits.rules.ts";

export class SkillError extends Error {}

interface FileEntry {
  path: string;
  bytes: Uint8Array;
  mode: number;
}

export type SkillEntry =
  | FileEntry
  | { path: string; mode: number; size: number; read: () => Uint8Array };

function fileSize(entry: SkillEntry) {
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

/** The fields of `SKILL.md` beside its name and description. */
export const frontmatterFields = z
  .object({
    license: z.string().optional(),
    compatibility: z.string().trim().min(1).max(limits.compatibility).optional(),
    metadata: z.record(z.string(), z.string()).optional(),
    "allowed-tools": z.union([z.string(), z.array(z.string())]).optional(),
  })
  .catchall(z.json());
/** Server names are hints only. A skill cannot choose an address or grant access. */
const requirement = z.union([z.string(), z.array(z.string())]);
export function requiredServers(frontmatter: unknown) {
  const fields = z
    .object({ requires: z.unknown(), metadata: z.unknown() })
    .partial()
    .safeParse(frontmatter).data;
  const metadata = z.object({ requires: z.string() }).safeParse(fields?.metadata).data;
  const value = requirement.safeParse(fields?.requires ?? metadata?.requires).data;
  const names = typeof value === "string" ? value.split(",") : (value ?? []);
  return [
    ...new Set(
      names
        .map((name) => name.trim())
        .filter((name) => name.length > 0 && name.length <= 80 && !/[\r\n]/u.test(name)),
    ),
  ].slice(0, 20);
}

const fields = frontmatterFields.extend({
  name: z.string().min(1),
  description: z.string().trim().min(1).max(limits.installedDescription),
});

function header(
  text: string,
  warnings?: Array<string>,
): z.ZodSafeParseResult<z.infer<typeof fields>> {
  try {
    const data: unknown = parse(text, { maxAliasCount: 0, logLevel: "error", stringKeys: true });
    return fields.safeParse(data, { reportInput: true });
  } catch {
    // A common unquoted description contains a colon followed by a space.
    if (warnings && /^description: +[^"' #\n].*: /mu.test(text)) {
      const fixed = text.replace(
        /^description: +([^ \n].*)$/mu,
        (_, value: string) => "description: " + JSON.stringify(value),
      );
      warnings.push("Added quotes around the description.");
      return header(fixed);
    }
    throw new SkillError("SKILL.md needs valid YAML in its frontmatter.");
  }
}

const nameFrom = (text: string) =>
  text
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/gu, "-")
    .replace(/^-/u, "")
    .slice(0, limits.name)
    .replace(/-$/u, "");

function readMarkdown(text: string, warnings?: Array<string>) {
  if (text.length > limits.markdown) {
    throw new SkillError(
      `SKILL.md has ${text.length} characters. The limit is ${limits.markdown}.`,
    );
  }
  const match = /^\uFEFF?---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)/u.exec(
    text.replaceAll("\r\n", "\n"),
  );
  if (text.includes("\0")) {
    throw new SkillError("SKILL.md is not a text file.");
  }
  if (!match) {
    throw new SkillError(
      "SKILL.md has no frontmatter. It has to begin with a name and a description between two lines of ---.",
    );
  }
  const parsed = header(match[1] ?? "", warnings);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const field = String(issue?.path[0] ?? "frontmatter");
    if (issue?.code === "too_big" && typeof issue.input === "string") {
      throw new SkillError(
        `The ${field} in SKILL.md has ${issue.input.length} characters. The limit is ${issue.maximum}.`,
      );
    }
    throw new SkillError(`Check the ${field} in SKILL.md.`);
  }
  const { name: original, description, ...frontmatter } = parsed.data;
  const name = nameFrom(original);
  if (!name || (!warnings && name !== original)) {
    throw new SkillError(
      `The name in SKILL.md needs 1 to ${limits.name} lowercase letters or digits, with single hyphens between words.`,
    );
  }
  if (name !== original) {
    warnings?.push(`Changed the name from “${original}” to “${name}”.`);
  }
  if (description.length > limits.description) {
    warnings?.push(
      `The description has ${description.length} characters. Agents see the first ${limits.description} in their list.`,
    );
  }
  return { name, description, frontmatter, body: match.input.slice(match[0].length) };
}

/** For a skill that is written in Runhall. */
export function parseSkill(text: string) {
  const skill = readMarkdown(text);
  if (skill.description.length > limits.description) {
    throw new SkillError(
      `The description in SKILL.md has ${skill.description.length} characters. The limit is ${limits.description}.`,
    );
  }
  if (Array.isArray(skill.frontmatter["allowed-tools"])) {
    throw new SkillError("Use a space-separated string for allowed-tools in SKILL.md.");
  }
  return skill;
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

export type Skill = ReturnType<typeof parseSkill> & {
  files: Array<{ path: string; bytes: Uint8Array; isExecutable: boolean }>;
};

type Markdown = Omit<Skill, "files">;

const markdownOf = ({ name, description, frontmatter, body }: Markdown) =>
  "---\n" +
  stringify({ ...frontmatter, name, description }, { sortMapEntries: true, lineWidth: 0 }) +
  "---\n" +
  body;

/** What a person or an agent writes keeps to the format, also when the skill came from elsewhere. */
export function checkWritten(skill: Markdown): Markdown {
  const { "allowed-tools": tools, ...frontmatter } = skill.frontmatter;
  const joined = Array.isArray(tools) ? tools.join(" ") : tools;
  return parseSkill(
    markdownOf({
      ...skill,
      frontmatter: frontmatterFields.parse(
        joined === undefined ? frontmatter : { ...frontmatter, "allowed-tools": joined },
      ),
    }),
  );
}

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
