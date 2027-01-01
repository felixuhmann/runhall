import { SKILL_MEGABYTES, textOf } from "@company/shared";

export function encode(bytes: Uint8Array): string {
  let binary = "";
  for (let at = 0; at < bytes.length; at += 32_768) {
    binary += String.fromCharCode(...bytes.subarray(at, at + 32_768));
  }
  return btoa(binary);
}

export const encodeText = (text: string) => encode(new TextEncoder().encode(text));

/** Null for a file that is not text. */
export const decodeText = (content: string) =>
  textOf(Uint8Array.from(atob(content), (character) => character.charCodeAt(0)));

/** The files a person chose, by their place in the folder when they chose one. */
export async function readFiles(chosen: Iterable<File>) {
  const files = [...chosen];
  if (files.reduce((sum, { size }) => sum + size, 0) > SKILL_MEGABYTES * 1_000_000) {
    throw new Error(`These files are larger than ${SKILL_MEGABYTES} MB together.`);
  }
  return Promise.all(
    files.map(async (file) => ({
      path: file.webkitRelativePath || file.name,
      content: encode(new Uint8Array(await file.arrayBuffer())),
    })),
  );
}

/** How many bytes a file in Base64 has. */
export const sizeOf = (content: string) =>
  Math.floor((content.length * 3) / 4) - (/=*$/u.exec(content)?.[0].length ?? 0);
