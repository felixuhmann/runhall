import { createHash } from "node:crypto";
import type { ThreadFile } from "@company/shared";
import { z } from "zod";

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

/** Repeating the call uses the same file and no second one. `parts` tell several of a call apart. */
export function fileIdOf(
  { job, step, call }: { job: { conversationId: string }; step: number; call: number },
  ...parts: Array<number>
): string {
  const hash = createHash("sha256")
    .update([job.conversationId, step, call, ...parts].join(" "))
    .digest("hex");
  return z
    .uuid()
    .parse(
      [
        hash.slice(0, 8),
        hash.slice(8, 12),
        "8" + hash.slice(13, 16),
        "8" + hash.slice(17, 20),
        hash.slice(20, 32),
      ].join("-"),
    );
}
