import type { SalesMatch } from "@company/shared";

/** A company, a contact or a deal that was found, and how well it fits. */
export type FoundSales = SalesMatch & { fit: number };

/** What fits less than this share of the best match is left out. */
export const LEAST_OF_BEST = 0.4;

/** One word of a query, or several in quotes that stand together. */
export interface Term {
  /** Terms with `or` between them share one. Finding any of them is enough. */
  unit: number;
  word: string;
  isQuoted: boolean;
  /** The last word, which someone may still be typing. */
  isBeginning: boolean;
  isExcluded: boolean;
}

/**
 * Reads a query the way people know it from other searches: "words together", `or` and `-without`.
 * `said` is what is left for the model that compares meanings.
 */
export function termsOf(query: string): { terms: Array<Term>; said: string } {
  const terms: Array<Term> = [];
  const said: Array<string> = [];
  let unit = 0;
  let isAlternative = false;
  const parts = [...query.matchAll(/(-?)"([^"]+)"|(-(?=\p{L}))?(\S+)/gu)];
  for (const [index, [, minusQuoted, quoted, minus, single = ""]] of parts.entries()) {
    const text = (quoted ?? single).replaceAll('"', "").trim();
    const isExcluded = Boolean(minusQuoted ?? minus);
    if (text.toLowerCase() === "or" && !quoted && terms.length > 0 && index < parts.length - 1) {
      isAlternative = true;
      continue;
    }
    if (!isExcluded) {
      said.push(text);
    }
    const isRepeated = terms.some((term) => term.word.toLowerCase() === text.toLowerCase());
    if (text && !isRepeated) {
      unit = isAlternative ? unit : unit + 1;
      terms.push({
        unit,
        word: text,
        isQuoted: quoted !== undefined,
        isBeginning:
          !quoted &&
          index === parts.length - 1 &&
          /^(?=.*\p{L})[\p{L}\p{N}]{2,}$/u.test(text) &&
          !isExcluded,
        isExcluded,
      });
    }
    isAlternative = false;
  }
  return { terms, said: said.join(" ") };
}

export type Snippet = Array<{ text: string; hit: boolean }>;

/** Without the Markdown of links, headings, bold text, code and tables. */
const plain = (markdown: string) =>
  markdown
    .replaceAll(/!?\[([^\][\n]*)\]\([^()\s]*\)/gu, "$1")
    .replaceAll(
      /^#{1,6} |^\|[\s|:-]+\|$|\*\*|`|<(?:page|issue|company|contact|deal):[^>\n]*>/gmu,
      "",
    )
    .replaceAll(/\s+/gu, " ")
    .trim();

/** How much before the first hit is shown. */
const BEFORE = 60;

/** For a regular expression that finds the text as it is written. */
export const literal = (text: string) => text.replaceAll(/[$()*+.?[\\\]^{|}]/gu, String.raw`\$&`);

/** The part of a passage with the most of the found words, which are marked in it. */
export function snippetOf(passage: string, found: Array<string>, length: number): Snippet {
  const text = plain(passage);
  const words = found
    .flatMap((word) => word.match(/[\p{L}\p{N}](?:.*[\p{L}\p{N}])?/su)?.[0] ?? [])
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
