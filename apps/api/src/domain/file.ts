import type { ThreadFile } from "@company/shared";

export type SentFile = ThreadFile;

/** ext4 allows 255 bytes. The rest is for a number that keeps two names apart. */
const LONGEST = 200;

function split(name: string): [string, string] {
  const dot = name.lastIndexOf(".");
  // A name such as `.env` has no ending, and a very long one is no ending either.
  return dot > 0 && name.length - dot <= 20 ? [name.slice(0, dot), name.slice(dot)] : [name, ""];
}

function shorten(text: string, bytes: number): string {
  let short = "";
  let length = 0;
  for (const character of text) {
    length += Buffer.byteLength(character);
    if (length > bytes) {
      break;
    }
    short += character;
  }
  return short;
}

/**
 * A name that is safe in a folder, a header and a line of text. It is the last part of a path,
 * without characters that nobody can see.
 */
export function safeName(given: string): string {
  const last = given.toWellFormed().split(/[/\\]/u).at(-1) ?? "";
  const clean = last
    .replaceAll(/[\p{C}\p{Zl}\p{Zp}\u{FFFD}]/gu, "")
    .trim()
    .normalize("NFC");
  if (/^\.*$/u.test(clean)) {
    return "file";
  }
  const [stem, ending] = split(clean);
  return shorten(stem, LONGEST - Buffer.byteLength(ending)) + ending;
}

/** The name itself, or `report 2.pdf` when the thread already has a `report.pdf`. */
export function freeName(name: string, taken: ReadonlySet<string>): string {
  const [stem, ending] = split(name);
  let free = name;
  for (let number = 2; taken.has(free); number += 1) {
    free = `${stem} ${number}${ending}`;
  }
  return free;
}

/** Browsers read the second form. The first one is for everything else. */
export const downloadHeader = (name: string) =>
  `attachment; filename="${name.replaceAll(/[^\w. -]/gu, "_")}"; filename*=UTF-8''${encodeURIComponent(
    name,
  ).replaceAll(/['()*]/gu, (it) => "%" + it.charCodeAt(0).toString(16).toUpperCase())}`;

const sizes = new Intl.NumberFormat("en", { maximumFractionDigits: 1 });
const sizeText = (bytes: number) =>
  bytes < 1000
    ? `${bytes} bytes`
    : bytes < 1_000_000
      ? `${sizes.format(bytes / 1000)} KB`
      : `${sizes.format(bytes / 1_000_000)} MB`;

/** Stands below the words that the files came with, for the model. */
export const filesText = (files: Array<ThreadFile>) =>
  files.length === 0
    ? ""
    : `\n\n[Sent with files: ${files.map((file) => `${inputPath(file)} (${sizeText(file.size)})`).join(", ")}]`;

/** Where the commands of a thread run, in the home folder of the computer. */
export const threadFolder = (conversationId: string) => "threads/" + conversationId;

/** What a command of the thread means by this path. The computer starts in the home folder. */
export function pathIn(conversationId: string, path: string): string {
  if (/^~(?:\/|$)/u.test(path)) {
    return "." + path.slice(1);
  }
  return path.startsWith("/") ? path : `${threadFolder(conversationId)}/${path}`;
}

/**
 * Where a file that came with a message is, below the folder of its thread. A folder for each one
 * keeps it apart from everything that the agent made.
 */
export const inputPath = ({ id, name }: Pick<ThreadFile, "id" | "name">) =>
  `inputs/${id.slice(0, 8)}/${name}`;
