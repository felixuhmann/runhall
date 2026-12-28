const LENGTH = 280;

/** Anything on the way to `close`, but no empty line, because formatting ends there. */
const WORDS = String.raw`(?<words>(?:(?!\n[ \t]*\n).)+?)`;
/** `*one*`, `**two**` or `***three***`. A run of three can also end one and two at once. */
const emphasis = (mark: string, count: number) =>
  String.raw`(?<open>(?<!${mark})${mark}{${count}}(?![${mark}\s]))${WORDS}` +
  String.raw`(?<close>(?<=[^\s${mark}](?:${mark}{${3 - count}})?)${mark}{${count}}(?!${mark}))`;
/** What Markdown puts around words: how it opens, the words, and how it closes. */
const PAIRS = [
  String.raw`(?<=^|\n)(?<open>(?<fence>${"`"}{3,}|~{3,})[^\n]*\n)(?<words>.*?)(?<close>\n\k<fence>)`,
  String.raw`(?<!${"`"})(?<open>(?<ticks>${"`"}+)(?!${"`"}))${WORDS}(?<close>(?<!${"`"})\k<ticks>(?!${"`"}))`,
  String.raw`(?<open>!?\[)(?<words>[^\]\n]*)(?<close>\]\([^)\n]*\))`,
  String.raw`(?<open><)(?<words>)(?<close>[^\s<>]+>)`,
  ...[1, 2, 3].map((count) => emphasis(String.raw`\*`, count)),
  // Inside a word, as in snake_case, it is a letter.
  ...[1, 2, 3].map((count) => String.raw`(?<!\w)${emphasis("_", count)}(?!\w)`),
  ...[1, 2].map((count) => emphasis("~", count)),
].map((pattern) => new RegExp(pattern, "suy"));

function pairAt(text: string, at: number) {
  for (const pattern of PAIRS) {
    pattern.lastIndex = at;
    const groups = pattern.exec(text)?.groups;
    if (groups) {
      const { open = "", words = "", close = "", fence, ticks } = groups;
      return { open, words, close, isCode: Boolean(fence ?? ticks) };
    }
  }
  return null;
}

/** Without half an emoji or the mark of an empty line of a list at the end. */
function ended(text: string) {
  const whole = text
    .replace(/\p{Surrogate}$/u, "")
    .replace(/(?<=^|\n)[ \t]*(?:[-*+>]|#{1,6}|\d+[.)]?)?\s*$/u, "")
    .trimEnd();
  // A fence only closes code when nothing follows on its line.
  return /(?:^|\n)(?:`{3,}|~{3,})$/u.test(whole) ? `${whole}\n…` : `${whole}…`;
}

/** How a text in Markdown begins. What the cut goes through is closed, so that no mark shows. */
export function excerptOf(text: string, length = LENGTH): string {
  if (text.length <= length) {
    return text;
  }
  for (let at = 0; at < length; at += 1) {
    if (text[at] === "\\") {
      at += 1;
      continue;
    }
    const pair = pairAt(text, at);
    if (!pair) {
      continue;
    }
    const { open, words, close, isCode } = pair;
    const end = at + open.length + words.length + close.length;
    if (end <= length) {
      at = end - 1;
      continue;
    }
    const before = text.slice(0, at);
    const room = length - at - open.length;
    if (room <= 0 || words === "") {
      return ended(before);
    }
    if (words.length <= room) {
      return ended(`${before}${open}${words}${close}`);
    }
    const inside = isCode ? ended(words.slice(0, room)) : excerptOf(words, room);
    return `${before}${open}${inside}${close}`;
  }
  return ended(text.slice(0, length));
}
