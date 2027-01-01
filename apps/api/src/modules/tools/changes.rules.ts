import { z } from "zod";
import {
  errorIn,
  hash,
  isAboutAnswer,
  isAboutEdit,
  isAboutSuccess,
  isAddress,
  isFields,
  isOtherId,
  isOwnId,
  momentOf,
  namesOf,
  putOn,
  said,
  valueOf,
  wordsIn,
} from "./answers.rules.ts";
import type { Fields, Json } from "./answers.rules.ts";

/** Beyond this a tool shows too much to be watched. */
export const MOST_MARKS = 4000;
/** A time this close to the look is the clock of the server, and not something that happened. */
const ABOUT_NOW_MS = 5 * 60_000;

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
  /** People and agents of a shared thread read `reason`, so it says nothing that a tool answered. */
  | { kind: "not_read"; because: NotRead; reason: string };

/**
 * What the last look saw. It has only hashes, because the answer can be the content of a mailbox.
 * `entries` are those with an ID, in their order.
 */
export const seen = z.object({ entries: z.array(z.string()), marks: z.array(z.string()) });
export type Seen = z.infer<typeof seen>;

/** What someone who wrote it could have given for a field. */
export interface Given {
  field: string;
  values: Array<string>;
}
/** An entry of a list inside another one, such as a message of a thread or a label of an issue. */
export interface Inner {
  mark: string;
  /** The IDs that name it, none for what only its content tells apart. */
  names: Array<string>;
  given: Array<Given>;
}
export interface Part {
  mark: string;
  text: string;
  given: Array<Given>;
  /** The entries in which it stands, from the outside in. */
  within: Array<Inner>;
  /** Remembered, but never new by itself. */
  isQuiet: boolean;
}
/** One line, one value or one entry of a list. */
export interface Item {
  /** Null for what only its content tells apart. */
  entry: (Inner & { ids: Array<string>; list: string; rank: number | null }) | null;
  /** The names of what it stands in, such as an issue that is read alone with its comments. */
  owners: Array<Array<string>>;
  whole: string;
  parts: Array<Part>;
}
export interface Contents {
  items: ReadonlyArray<Item>;
  /** One thing alone, as if it stood in a list. A server that gives one text for each email does that. */
  asRow: Item | null;
  /** Whether it is a list, and whether there is one anywhere in it. */
  isList: boolean;
  hasList: boolean;
  error: ReturnType<typeof errorIn>;
}

/** What is new in one item. */
export interface Change {
  item: Item;
  /** Whether the item itself is new, and not something in it. */
  isAdded: boolean;
  parts: Array<{
    part: Part;
    /** Whether the innermost entry in which it stands is new with it. */
    isInNew: boolean;
  }>;
}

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

const isAboutNow = (value: Json, now: Date) => {
  const times = typeof value === "number" ? [value, value * 1000] : [momentOf(value) ?? Number.NaN];
  return times.some((at) => Math.abs(at - now.getTime()) < ABOUT_NOW_MS);
};

const COUNTS = new Set(
  "count items limit offset page remaining results size total unread".split(" "),
);
/** Such as unreadCount or total, which say again how many entries there are, or hasMore. */
function isCounter(key: string, value: Json): boolean {
  const words = wordsIn(key);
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
  const own = named.find(({ key }) => isOwnId(key));
  const some = own ? [own] : named.filter(({ key }) => isOtherId(key));
  const address = named.find(({ key }) => isAddress(key));
  const found = some.length === 0 && address ? [address] : some;
  return found.map(({ id }) => id);
}

/** Its place in time, or else its number. */
function rankOf(fields: Fields, [id = ""]: Array<string>): number | null {
  const times = Object.values(fields).flatMap((value) => momentOf(value) ?? []);
  return times[0] ?? (/^\d+$/u.test(id) ? Number(id) : null);
}

const namesIn = (value: Json) => (isFields(value) ? namesOf(value).map(({ id }) => id) : []);
/** The texts of an entry such as a label, which has an ID and a name. Of what happens in a thing, none. */
const givenFor = (field: string, entry: Json): Array<Given> =>
  putOn(field)
    ? [{ field, values: (isFields(entry) ? Object.values(entry) : [entry]).flatMap(said) }]
    : [];

/**
 * What can be new in an entry with an ID: its texts, its numbers, and the entries inside it, such as the
 * emails of a thread. Someone who reads an email changes a yes, a count, a time or a label, so these say
 * nothing.
 */
function partsOf(
  fields: Fields,
  path: string,
  { ids = [], around = [] }: { ids?: Array<string>; around?: Array<Given> },
): Array<Part> {
  return Object.entries(fields).flatMap(([key, value]): Array<Part> => {
    const at = `${path}.${key}`;
    const isItsId = isOwnId(key) || isOtherId(key) || isAddress(key);
    if (isAboutEdit(key) || (isItsId && said(value).some((id) => ids.includes(id)))) {
      return [];
    }
    if (isFields(value)) {
      return partsOf(value, at, { around: givenFor(key, value) });
    }
    if (Array.isArray(value)) {
      return value.filter(isFields).flatMap((entry) => {
        const entryIds = idsOf(entry);
        const id = entryIds.join(" ");
        const text = JSON.stringify(entry);
        const given = givenFor(key, entry);
        const mark = hash(at, id || steady(text));
        const inner: Inner = { mark, names: id ? namesIn(entry) : [], given };
        const inside = id ? partsOf(entry, `${at}.${id}`, { ids: entryIds }) : [];
        return [
          { mark, text, given, within: [inner], isQuiet: false },
          ...inside.map((part) => ({ ...part, text, within: [inner, ...part.within] })),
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
    const given = [{ field: key, values: said(value) }, ...around];
    const mark = hash(at, steady(withoutQuery(text)));
    return isKnown ? [] : [{ mark, text: `${key}: ${text}`, given, within: [], isQuiet: false }];
  });
}

const hasList = (value: Json): boolean =>
  Array.isArray(value)
    ? value.length === 0 || value.some(isFields)
    : isFields(value) && Object.values(value).some(hasList);

interface Around {
  hasList: boolean;
  now: Date;
  owners: Item["owners"];
  given: Array<Given>;
}

const lastOf = (path: string) => path.split(".").at(-1) ?? "";

function rowOf(entry: Json, path: string, { owners }: Around): Item {
  const whole = textIn(entry);
  const ids = isFields(entry) ? idsOf(entry) : [];
  const field = lastOf(path);
  const given = givenFor(field, entry);
  if (!isFields(entry) || ids.length === 0) {
    const mark = hash(path, steady(whole));
    const values = isFields(entry) ? given : [{ field, values: said(entry) }];
    const part = { mark, text: whole, given: values, within: [], isQuiet: false };
    return { entry: null, owners, whole, parts: [part] };
  }
  const id = ids.join(" ");
  const names = namesIn(entry);
  return {
    entry: { mark: hash(path, id), names, given, ids, list: path, rank: rankOf(entry, ids) },
    owners,
    whole,
    parts: partsOf(entry, `${path}.${id}`, { ids }),
  };
}

/**
 * The answer of a tool as single things: the entries of its lists, and each value beside them, except those
 * that only count the entries or say whether that worked.
 */
function itemsOf(value: Json, path: string, around: Around): Array<Item> {
  if (Array.isArray(value)) {
    return value.map((entry) => rowOf(entry, path, around));
  }
  if (isFields(value)) {
    const names = namesIn(value);
    // Whoever an issue is given to is no thing of its own here.
    const isOwner = names.length > 0 && around.given.length === 0;
    const owners = isOwner ? [...around.owners, names] : around.owners;
    return Object.entries(value).flatMap(([key, inner]) =>
      isAboutAnswer(key) ||
      isAboutEdit(key) ||
      (around.hasList && isCounter(key, inner)) ||
      (around.hasList && owners.length === 0 && isAboutSuccess(key))
        ? []
        : itemsOf(inner, path ? `${path}.${key}` : key, {
            ...around,
            owners,
            given: isFields(inner) ? givenFor(key, inner) : around.given,
          }),
    );
  }
  if (value === null) {
    return [];
  }
  const { owners, given } = around;
  return textIn(value)
    .split("\n")
    .filter((line) => /[\p{L}\p{N}]/u.test(line))
    .map((line) => {
      const text = path ? `${path}: ${line}` : line;
      const part: Part = {
        mark: hash(path, steady(line)),
        text,
        given: [{ field: lastOf(path), values: [line.trim()] }, ...given],
        within: [],
        isQuiet: isAboutNow(value, around.now),
      };
      return { entry: null, owners, whole: text, parts: [part] };
    });
}

/** Null when it is too much to be watched. */
export function contentsOf(text: string, now: Date): Contents | null {
  const value = valueOf(text);
  const around: Around = { hasList: hasList(value), now, owners: [], given: [] };
  // The same line can stand there twice, and a third one is new.
  const times = new Map<string, number>();
  const items = itemsOf(value, "", around).map((item) => {
    if (item.entry) {
      return item;
    }
    const parts = item.parts.map((part) => {
      const count = (times.get(part.mark) ?? 0) + 1;
      times.set(part.mark, count);
      // Nobody knows which of them someone else wrote.
      return count === 1 ? part : { ...part, given: [], mark: hash(part.mark, String(count)) };
    });
    return { ...item, parts };
  });
  const asRow = isFields(value) ? rowOf(value, "", around) : null;
  const all = asRow ? [...items, asRow] : items;
  const marks = all.reduce((sum, { parts }) => sum + parts.length + 1, 0);
  return marks > MOST_MARKS
    ? null
    : {
        items,
        asRow,
        isList: Array.isArray(value),
        hasList: around.hasList,
        error: errorIn(value),
      };
}

/** That a look saw a list which stands in nothing. One of its entries can come alone later. */
const WAS_LIST = hash("list");

/** One thing alone also stands there as an entry, because it can be one of a list later. */
const rowsIn = ({ items, asRow }: Contents) => [...items, ...(asRow ? [asRow] : [])];
const entriesOf = (contents: Contents) => rowsIn(contents).flatMap(({ entry }) => entry ?? []);

/**
 * Whether the server said that something went wrong, and not what is there. Beside other values an error
 * can be what someone waits for, so then it only counts in place of entries that were there.
 */
export function isFailed(contents: Contents, before: Seen | null): boolean {
  const hadEntries = before !== null && before.entries.length > 0;
  const isGone = hadEntries && entriesOf(contents).length === 0;
  return contents.error === "alone" || (contents.error === "beside" && isGone);
}

const together = (now: Array<string>, older: Array<string>) =>
  [...new Set([...now, ...older])].slice(0, MOST_MARKS);

/**
 * What the next look compares with. When no entry of before is there, the answer can have been wrong for
 * a moment, so those stay beside the new ones and do not come again.
 */
export function seenOf(contents: Contents, before: Seen | null): Seen {
  const entries = entriesOf(contents).map(({ mark }) => mark);
  const isList = contents.isList || before?.marks.includes(WAS_LIST);
  const marks = [
    ...(isList ? [WAS_LIST] : []),
    ...rowsIn(contents).flatMap(({ parts }) => parts.map(({ mark }) => mark)),
  ];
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
export function changesIn(contents: Contents, before: Seen): Array<Change> {
  const { items, asRow, hasList: isListed } = contents;
  const known = new Set([...before.entries, ...before.marks]);
  const isRow =
    asRow !== null &&
    (known.has(WAS_LIST) || (asRow.entry !== null && !known.has(asRow.entry.mark)));
  // “No emails found” in place of a list only says that all are gone.
  if (before.entries.length > 0 && !isListed && !asRow?.entry) {
    return [];
  }
  const moved = movedUp(contents, before);
  return (isRow ? [asRow] : items).flatMap((item) => {
    const isAdded = item.entry !== null && !known.has(item.entry.mark);
    if (isAdded && moved.has(item.entry?.mark ?? "")) {
      return [];
    }
    const parts = item.parts.flatMap((part) =>
      part.isQuiet || known.has(part.mark)
        ? []
        : { part, isInNew: part.within.some(({ mark }) => !known.has(mark)) },
    );
    return isAdded || parts.length > 0 ? { item, isAdded, parts } : [];
  });
}
