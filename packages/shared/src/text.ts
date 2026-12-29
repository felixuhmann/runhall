/** The text of a file, or null for one that is not text. */
export function textOf(bytes: Uint8Array): string | null {
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return text.includes("\0") ? null : text;
  } catch {
    return null;
  }
}

/** For comparing words. Accents, capitals and quotation marks do not count, and models like to add the last. */
const plain = (text: string) =>
  text
    .normalize("NFD")
    .replaceAll(/[\p{M}"'“”„‘’]/gu, "")
    .toLowerCase();
/** Whether every word is somewhere in the texts. */
export const hasWords = (texts: Array<string | null>, words: string) => {
  const text = plain(texts.filter((part) => part !== null).join("\n"));
  return plain(words)
    .split(/\s+/u)
    .every((word) => text.includes(word));
};
