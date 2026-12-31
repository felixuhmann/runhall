import { crc32, inflateRawSync } from "node:zlib";
import { zipSync } from "fflate";
import type { Zippable } from "fflate";
import { checkPaths, SkillError, skillPath } from "./files.rules.ts";
import type { SkillEntry } from "./files.rules.ts";
import { writeFolder } from "./folder.rules.ts";
import { SKILL_LIMITS as limits } from "./limits.rules.ts";
import type { Skill } from "./markdown.rules.ts";

const invalid = () => new SkillError("The zip is incomplete or damaged.");

function directoryOf(zip: Buffer) {
  const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]));
  if (end < 0 || end + 22 > zip.length || end + 22 + zip.readUInt16LE(end + 20) !== zip.length) {
    throw invalid();
  }
  const count = zip.readUInt16LE(end + 10);
  const start = zip.readUInt32LE(end + 16);
  if (
    zip.readUInt32LE(end + 4) !== 0 ||
    zip.readUInt16LE(end + 8) !== count ||
    start + zip.readUInt32LE(end + 12) !== end
  ) {
    throw new SkillError("Use a complete, single zip without ZIP64.");
  }
  if (count > limits.archiveEntries) {
    throw new SkillError(`The zip has ${count} entries. The limit is ${limits.archiveEntries}.`);
  }
  return { start, end, count, comment: zip.toString("utf8", end + 22) };
}

function fileAt(zip: Buffer, offset: number, start: number, end: number) {
  if (offset + 46 > end || zip.readUInt32LE(offset) !== 0x02_01_4b_50) {
    throw invalid();
  }
  const flags = zip.readUInt16LE(offset + 8);
  const method = zip.readUInt16LE(offset + 10);
  const checksum = zip.readUInt32LE(offset + 16);
  const length = zip.readUInt32LE(offset + 20);
  const size = zip.readUInt32LE(offset + 24);
  const nameLength = zip.readUInt16LE(offset + 28);
  const next =
    offset + 46 + nameLength + zip.readUInt16LE(offset + 30) + zip.readUInt16LE(offset + 32);
  const mode = zip.readUInt16LE(offset + 40);
  const local = zip.readUInt32LE(offset + 42);
  if (next > end || zip.readUInt16LE(offset + 34) !== 0) {
    throw invalid();
  }
  const raw = zip.subarray(offset + 46, offset + 46 + nameLength);
  let name;
  try {
    name = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(raw);
  } catch {
    throw new SkillError("The zip needs UTF-8 file names.");
  }
  const directory = name.endsWith("/");
  const path = skillPath(directory ? name.slice(0, -1) : name, limits.archivePath);
  const kind = mode & 0o17_0000;
  if (kind && kind !== 0o12_0000 && kind !== (directory ? 0o04_0000 : 0o10_0000)) {
    throw new SkillError(`${path} is a link or a special file. Use only regular files.`);
  }
  if (flags & 1 || (method !== 0 && method !== 8) || zip.readUInt16LE(offset + 6) >= 45) {
    throw new SkillError(
      `Use a standard, unencrypted zip with stored or deflated files for ${path}.`,
    );
  }
  if (size > length * limits.compressionRatio) {
    throw new SkillError(
      `${path} exceeds the compression ratio limit of ${limits.compressionRatio}.`,
    );
  }
  if (
    local + 30 > start ||
    zip.readUInt32LE(local) !== 0x04_03_4b_50 ||
    zip.readUInt16LE(local + 6) !== flags ||
    zip.readUInt16LE(local + 8) !== method ||
    (!(flags & 8) &&
      (zip.readUInt32LE(local + 14) !== checksum ||
        zip.readUInt32LE(local + 18) !== length ||
        zip.readUInt32LE(local + 22) !== size)) ||
    zip.readUInt16LE(local + 26) !== nameLength ||
    !zip.subarray(local + 30, local + 30 + nameLength).equals(raw)
  ) {
    throw new SkillError(`The zip has inconsistent headers for ${path}.`);
  }
  const data = local + 30 + nameLength + zip.readUInt16LE(local + 28);
  if (data + length > start || (directory && size !== 0) || (method === 0 && size !== length)) {
    throw new SkillError(`The zip has the wrong size for ${path}.`);
  }
  return {
    next,
    path,
    mode,
    size,
    method,
    checksum,
    directory,
    content: zip.subarray(data, data + length),
  };
}

function unpack({ path, mode, content, method, size, checksum }: ReturnType<typeof fileAt>) {
  if ((mode & 0o17_0000) === 0o12_0000) {
    throw new SkillError(`Cannot read the symbolic link ${path}.`);
  }
  let bytes;
  try {
    bytes =
      method === 0 ? content : inflateRawSync(content, { maxOutputLength: Math.max(1, size) });
  } catch {
    throw new SkillError(`Could not unpack ${path} at its stated size.`);
  }
  if (bytes.length !== size || crc32(bytes) !== checksum) {
    throw new SkillError(`The size or checksum of ${path} is wrong.`);
  }
  return bytes;
}

/** Check the whole directory and its expansion budget before inflating any file. */
export function readZip(bytes: Uint8Array) {
  if (bytes.length > limits.downloadBytes) {
    throw new SkillError(
      `The zip has ${bytes.length} bytes. The limit is ${limits.downloadBytes}.`,
    );
  }
  const zip = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const { start, end, count, comment } = directoryOf(zip);
  let offset = start;
  let total = 0;
  const files: Array<SkillEntry> = [];
  for (let i = 0; i < count; i++) {
    const file = fileAt(zip, offset, start, end);
    offset = file.next;
    total += file.size;
    if (total > limits.unpackedBytes) {
      throw new SkillError(
        `Unpacking ${file.path} would bring the zip to ${total} bytes. The limit is ${limits.unpackedBytes}.`,
      );
    }
    if (!file.directory) {
      const { path, mode, size } = file;
      files.push({ path, mode, size, read: () => unpack(file) });
    }
  }
  if (offset !== end) {
    throw invalid();
  }
  checkPaths(files);
  return { comment, entries: files };
}

export function writeZip(folder: Skill) {
  const files: Zippable = {};
  Object.setPrototypeOf(files, null);
  for (const { path, bytes, mode } of writeFolder(folder)) {
    files[path] = [bytes, { os: 3, attrs: mode << 16 }];
  }
  // Even a highly repetitive file must pass the same ratio check on reimport.
  return zipSync(files, { level: 0 });
}
