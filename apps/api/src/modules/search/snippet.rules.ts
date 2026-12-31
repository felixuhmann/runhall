import { literal } from "../../platform/regexp.ts";

export type Snippet = Array<{ text: string; hit: boolean }>;

/** The length of a snippet for a model. */
export const PASSAGE_LENGTH = 400;

/** Without the Markdown of links, headings, bold text, code and tables. */
const plain = (markdown: string) =>
  markdown
    .replaceAll(/!?\[([^\][\n]*)\]\([^()\s]*\)/gu, "$1")
    .replaceAll(
      /^#{1,6} |^\|[\s|:-]+\|$|\*\*|`|<(?:page|issue|company|contact|deal|routine):[^>\n]*>/gmu,
      "",
    )
    .replaceAll(/\s+/gu, " ")
    .trim();

/** How much before the first hit is shown. */
const BEFORE = 60;

/** The part of a passage with the most of the found words, which are marked in it. */
export function snippetOf(passage: string, found: Array<string>, length: number): Snippet {
  const text = plain(passage);
  const words = found
    .flatMap((word) => /[\p{L}\p{N}](?:.*[\p{L}\p{N}])?/su.exec(word)?.[0] ?? [])
    .toSorted((a, b) => b.length - a.length)
    .map(literal);
  const hits =
    words.length === 0
      ? []
      : [
          ...text.matchAll(
            new RegExp(`(?<![\\p{L}\\p{N}])(?:${words.join("|")})(?![\\p{L}\\p{N}])`, "giu"),
          ),
        ].map(({ index, 0: hit }) => ({ start: index, end: index + hit.length, hit }));
  const countFrom = (start: number) =>
    new Set(
      hits
        .filter((it) => it.start >= start && it.end <= start + length - BEFORE)
        .map(({ hit }) => hit.toLowerCase()),
    ).size;
  let best = { start: 0, count: 0 };
  for (const { start } of hits) {
    const count = countFrom(start);
    if (count > best.count) {
      best = { start, count };
    }
  }
  // Both ends stand between two words.
  const early = Math.max(0, Math.min(best.start - BEFORE, text.length - length));
  const start = early === 0 ? 0 : Math.min(text.indexOf(" ", early) + 1, best.start);
  const late = start + length;
  const end = late >= text.length ? text.length : Math.max(text.lastIndexOf(" ", late), start);
  const segments: Snippet = [];
  let at = start;
  for (const hit of hits.filter((it) => it.start >= start && it.end <= end)) {
    segments.push({ text: text.slice(at, hit.start), hit: false }, { text: hit.hit, hit: true });
    at = hit.end;
  }
  segments.push({ text: text.slice(at, end), hit: false });
  return segments.filter((segment) => segment.text !== "");
}
