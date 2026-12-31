import { createHash } from "node:crypto";
import { z } from "zod";

/** Beyond this a tool shows too much to be watched. */
export const MOST_MARKS = 4000;
/** Of what is new, for the model. It can look at the rest itself. */
export const TOLD = { entries: 30, entry: 2000, all: 16_000 };
/** A time this close to the look is the clock of the server, and not something that happened. */
const ABOUT_NOW_MS = 5 * 60_000;
/** A shorter ID can stand by chance in what a run wrote. */
const TELLING_ID = 4;

/**
 * `signed_out`, `gone`, `not_allowed` and `invalid` stay until someone does something. The others can
 * be over at the next look.
 */
export type NotRead =
  | "signed_out"
  | "gone"
  | "not_allowed"
  | "invalid"
  | "refused"
  | "too_long"
  | "too_much"
  | "away";
export type Answer =
  /** `serverId` is null for a tool of Runhall. `name` is that of the tool, as people know it. */
  | { kind: "read"; text: string; name: string; serverId: string | null }
  /**
   * `reason` is for the people of the routine and says nothing that a tool answered. That is in
   * `details`, for the agent alone.
   */
  | { kind: "not_read"; because: NotRead; reason: string; details: string | null };

/**
 * What the last look saw. It has only hashes, because the answer can be the content of a mailbox.
 * `entries` are those with an ID, in their order.
 */
export const seen = z.object({ entries: z.array(z.string()), marks: z.array(z.string()) });
export type Seen = z.infer<typeof seen>;

interface Part {
  mark: string;
  text: string;
  /** Remembered, but never new by itself. */
  isQuiet: boolean;
}
/** One line, one value or one entry of a list. */
interface Item {
  /** Null for what only its content tells apart. */
  entry: { mark: string; ids: Array<string>; list: string; rank: number | null } | null;
  whole: string;
  parts: Array<Part>;
}
export interface Contents {
  items: ReadonlyArray<Item>;
  /** Whether it is plain text and not data. */
  isText: boolean;
}

export interface News {
  /** What tells it apart, for an entry that has an ID. */
  ids: Array<string>;
  /** Whether the entry itself is new, and not something in it. */
  isAdded: boolean;
  text: string;
}

type Json = z.core.util.JSONType;
type Fields = Record<string, Json>;
const isFields = (value: Json | undefined): value is Fields =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const hash = (...of: Array<string>) =>
  createHash("sha256").update(JSON.stringify(of)).digest("base64url").slice(0, 12);

/** “3 minutes ago” is another text at each look. */
const steady = (text: string) =>
  text
    .replaceAll(
      /\b(?:just now|(?:an?|\d+) ?(?:s|sec|second|m|min|minute|h|hr|hour|d|day|w|week|month|y|year)s? ago)\b/giu,
      "…",
    )
    .trim();
/** The same file gets another signature in its address at each look. */
const withoutQuery = (text: string) =>
  /^https?:\/\/[^\s?#]+[?#]\S*$/u.test(text) ? text.replace(/[?#].*$/u, "") : text;

const MOMENT =
  /^(?:\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}.*)?|(?:[A-Z][a-z]{2}, )?\d{1,2} [A-Z][a-z]{2} \d{4} .+)$/u;
/** When a value is nothing but a time, that time. */
function momentOf(value: Json): number | null {
  if (typeof value === "string") {
    const at = MOMENT.test(value) ? Date.parse(value) : Number.NaN;
    return Number.isNaN(at) ? null : at;
  }
  return null;
}
const isAboutNow = (value: Json, now: Date) => {
  const times = typeof value === "number" ? [value, value * 1000] : [momentOf(value) ?? Number.NaN];
  return times.some((at) => Math.abs(at - now.getTime()) < ABOUT_NOW_MS);
};
/** Where the next page begins and how often the server was asked says nothing about what is there. */
const isAboutAnswer = (key: string) => /(?:token|cursor|etag|request_?id|trace_?id)$/iu.test(key);

const COUNTS = new Set(
  "count items limit offset page remaining results size total unread".split(" "),
);
/** Such as unreadCount or total, which say again how many entries there are, or hasMore. */
function isCounter(key: string, value: Json): boolean {
  const words = key.split(/(?=[A-Z])|[_\- ]/u).map((word) => word.toLowerCase());
  return typeof value === "boolean"
    ? words.includes("more") || words.includes("next")
    : typeof value === "number" &&
        // Gmail says resultSizeEstimate.
        (COUNTS.has(words.at(-1) ?? "") || key.endsWith("SizeEstimate"));
}
const isTime = (key: string) => /(?:[Dd]ate|[Tt]ime|[Tt]imestamp|_at|At)$/u.test(key);

const textIn = (value: Json) => (typeof value === "string" ? value : JSON.stringify(value));

/** What tells an entry apart from the others of its list for as long as it exists. */
function idsOf(fields: Fields): Array<string> {
  const named = Object.entries(fields).flatMap(([key, value]) =>
    typeof value === "string" || typeof value === "number" ? [{ key, id: String(value) }] : [],
  );
  const own = named.find(({ key }) => /^(?:_?id|uid|uuid|guid|key|issue)$/iu.test(key));
  const some = own ? [own] : named.filter(({ key }) => /(?:[a-z]I[dD]|_id)$/u.test(key));
  const address = named.find(({ key }) => /^(?:url|link|href|uri|path)$/iu.test(key));
  const found = some.length === 0 && address ? [address] : some;
  return found.map(({ id }) => id);
}

/** Its place in time, or else its number. */
function rankOf(fields: Fields, [id = ""]: Array<string>): number | null {
  const times = Object.values(fields).flatMap((value) => momentOf(value) ?? []);
  return times[0] ?? (/^\d+$/u.test(id) ? Number(id) : null);
}

/**
 * What can be new in an entry with an ID: its texts, its numbers, and the entries inside it, such as the
 * emails of a thread. Someone who reads an email changes a yes, a count, a time or a label, so these say
 * nothing.
 */
function partsOf(fields: Fields, path: string): Array<Part> {
  return Object.entries(fields).flatMap(([key, value]) => {
    const at = `${path}.${key}`;
    if (isFields(value)) {
      return partsOf(value, at);
    }
    if (Array.isArray(value)) {
      return value.filter(isFields).flatMap((inner) => {
        const ids = idsOf(inner);
        const id = ids.join(" ");
        const text = JSON.stringify(inner);
        return ids.length === 0
          ? { mark: hash(at, steady(text)), text, isQuiet: false }
          : [
              { mark: hash(at, id), text, isQuiet: false },
              ...partsOf(inner, `${at}.${id}`).map((part) => ({ ...part, text })),
            ];
      });
    }
    const isKnown =
      value === null ||
      typeof value === "boolean" ||
      value === "" ||
      momentOf(value) !== null ||
      (typeof value === "number" && (isTime(key) || isCounter(key, value))) ||
      isAboutAnswer(key);
    const text = textIn(value);
    return isKnown
      ? []
      : { mark: hash(at, steady(withoutQuery(text))), text: `${key}: ${text}`, isQuiet: false };
  });
}

const hasList = (value: Json): boolean =>
  Array.isArray(value)
    ? value.length === 0 || value.some(isFields)
    : isFields(value) && Object.values(value).some(hasList);

/**
 * The answer of a tool as single things: the entries of its lists, and each value beside them, except those
 * that only count the entries.
 */
function itemsOf(value: Json, path: string, context: { hasList: boolean; now: Date }): Array<Item> {
  if (Array.isArray(value)) {
    return value.flatMap((entry) => {
      const whole = textIn(entry);
      const ids = isFields(entry) ? idsOf(entry) : [];
      if (!isFields(entry) || ids.length === 0) {
        return {
          entry: null,
          whole,
          parts: [{ mark: hash(path, steady(whole)), text: whole, isQuiet: false }],
        };
      }
      const id = ids.join(" ");
      return {
        entry: { mark: hash(path, id), ids, list: path, rank: rankOf(entry, ids) },
        whole,
        parts: partsOf(entry, `${path}.${id}`),
      };
    });
  }
  if (isFields(value)) {
    return Object.entries(value).flatMap(([key, inner]) =>
      isAboutAnswer(key) || (context.hasList && isCounter(key, inner))
        ? []
        : itemsOf(inner, path ? `${path}.${key}` : key, context),
    );
  }
  if (value === null) {
    return [];
  }
  return textIn(value)
    .split("\n")
    .filter((line) => /[\p{L}\p{N}]/u.test(line))
    .map((line) => {
      const text = path ? `${path}: ${line}` : line;
      const isQuiet = isAboutNow(value, context.now);
      return {
        entry: null,
        whole: text,
        parts: [{ mark: hash(path, steady(line)), text, isQuiet }],
      };
    });
}

const parsed = (text: string): Json | undefined => {
  try {
    return z.json().parse(JSON.parse(text));
  } catch {
    return undefined;
  }
};

/**
 * What an answer says. A server gives its data and the same again as text, or one text for each entry,
 * and all of that comes as one text with a line break between.
 */
function valueOf(text: string): Json {
  const one = parsed(text);
  if (one !== undefined) {
    return one;
  }
  const many = parsed(`[${text.replaceAll(/([}\]])\n(?=[{[])/gu, "$1,")}]`);
  const blocks = Array.isArray(many) ? many : [parsed(text.split("\n", 1)[0] ?? "") ?? null];
  const [first = null, ...others] = blocks;
  if (!isFields(first) && !Array.isArray(first)) {
    return text;
  }
  const inFirst = JSON.stringify(first);
  const isRepeated = others.every((other) => inFirst.includes(JSON.stringify(other)));
  return isRepeated ? first : [first, ...others];
}

/** Null when it is too much to be watched. */
export function contentsOf(text: string, now: Date): Contents | null {
  const value = valueOf(text);
  const items = itemsOf(value, "", { hasList: hasList(value), now });
  // The same line can stand there twice, and a third one is new.
  const times = new Map<string, number>();
  const counted = items.map((item) => {
    if (item.entry) {
      return item;
    }
    const parts = item.parts.map((part) => {
      const count = (times.get(part.mark) ?? 0) + 1;
      times.set(part.mark, count);
      return count === 1 ? part : { ...part, mark: hash(part.mark, String(count)) };
    });
    return { ...item, parts };
  });
  const marks = counted.reduce((sum, { parts }) => sum + parts.length + 1, 0);
  return marks > MOST_MARKS ? null : { items: counted, isText: typeof value === "string" };
}

const together = (now: Array<string>, older: Array<string>) =>
  [...new Set([...now, ...older])].slice(0, MOST_MARKS);

const entriesOf = ({ items }: Contents) => items.flatMap(({ entry }) => entry ?? []);

/**
 * What the next look compares with. When no entry of before is there, the answer can have been wrong for
 * a moment, so those stay beside the new ones and do not come again.
 */
export function seenOf(contents: Contents, before: Seen | null): Seen {
  const entries = entriesOf(contents).map(({ mark }) => mark);
  const marks = contents.items.flatMap(({ parts }) => parts.map(({ mark }) => mark));
  const isOther = before !== null && !before.entries.some((mark) => entries.includes(mark));
  const kept = isOther && before.entries.length > 0 ? before : { entries: [], marks: [] };
  return {
    entries: together(entries, kept.entries),
    marks: together(marks, kept.marks),
  };
}

/**
 * Older entries that moved up at the end of a list, because others left it. A list that begins with its
 * oldest entry gets new ones there, so in that one they count.
 */
function movedUp(contents: Contents, before: Seen): Set<string> {
  const known = new Set(before.entries);
  const all = entriesOf(contents);
  const now = new Set(all.map(({ mark }) => mark));
  let gone = before.entries.filter((mark) => !now.has(mark)).length;
  const moved = new Set<string>();
  for (const list of Object.values(Object.groupBy(all, (entry) => entry.list))) {
    const [first, last] = [list?.[0]?.rank ?? null, list?.at(-1)?.rank ?? null];
    const isOldestFirst = first !== null && last !== null && first < last;
    const end = list?.findLastIndex(({ mark }) => known.has(mark)) ?? -1;
    if (!list || end === -1 || isOldestFirst) {
      continue;
    }
    for (const { mark } of list
      .slice(end + 1)
      .toReversed()
      .slice(0, gone)) {
      moved.add(mark);
      gone -= 1;
    }
  }
  return moved;
}

/** What is there and was not at the last look. What is gone never counts. */
export function newIn(contents: Contents, before: Seen): Array<News> {
  const known = new Set([...before.entries, ...before.marks]);
  const moved = movedUp(contents, before);
  // “No emails found” in place of a list only says that all are gone.
  if (before.entries.length > 0 && contents.isText) {
    return [];
  }
  return contents.items.flatMap(({ entry, whole, parts }) => {
    if (entry && !known.has(entry.mark)) {
      return moved.has(entry.mark) ? [] : { ids: entry.ids, isAdded: true, text: whole };
    }
    const added = parts.filter(({ mark, isQuiet }) => !isQuiet && !known.has(mark));
    if (added.length === 0) {
      return [];
    }
    const texts = [...new Set(added.map(({ text }) => text))].join("\n");
    return {
      ids: entry?.ids ?? [],
      isAdded: false,
      text: entry ? `${entry.ids.join(" ")}\n${texts}` : texts,
    };
  });
}

/** IDs in what runs of routines wrote. `isMade` is whether a tool answered with it and was not given it. */
export type Written = ReadonlyArray<{ id: string; isMade: boolean }>;

/** What tells whether a run wrote these things itself. */
export const tellingIds = (news: ReadonlyArray<News>) => [
  ...new Set(news.flatMap(({ ids }) => ids.filter((id) => id.length >= TELLING_ID))),
];

/**
 * Leaves out what runs of routines wrote themselves. Whoever only put a label on a new email has not
 * written it, so a new entry counts as theirs when they got its ID back. A reply of someone else in the
 * same thread has an ID of its own.
 */
export function withoutOwn(news: ReadonlyArray<News>, written: Written): Array<News> {
  const own = new Map(written.map(({ id, isMade }) => [id, isMade]));
  return news.filter((one) => {
    const ids = tellingIds([one]);
    return ids.length === 0 || !ids.every((id) => (one.isAdded ? own.get(id) : own.has(id)));
  });
}

/** `more` is how many more are new. */
export const told = z.object({ entries: z.array(z.string()), more: z.int() });
export type Told = z.infer<typeof told>;

/** As much of it as a model gets. */
export function toTell(news: ReadonlyArray<News>): Told {
  const entries: Array<string> = [];
  let left = TOLD.all;
  for (const { text } of news.slice(0, TOLD.entries)) {
    const short = text.slice(0, TOLD.entry).toWellFormed();
    if (short.length > left) {
      break;
    }
    entries.push(short.length < text.length ? `${short}…` : short);
    left -= short.length;
  }
  return { entries, more: news.length - entries.length };
}
