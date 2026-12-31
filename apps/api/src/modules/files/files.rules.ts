import type { ThreadFile } from "@company/shared";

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

export const isSameFiles = (files: Array<ThreadFile>, ids: Array<string>) =>
  files.length === ids.length && files.every(({ id }, index) => id === ids[index]);
