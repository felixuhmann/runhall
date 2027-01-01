import { z } from "zod";
import {
  errorIn,
  fieldsIn,
  hash,
  isAboutSuccess,
  isAddress,
  isCounter,
  isFields,
  isOtherId,
  isOwnId,
  momentOf,
  said,
  valuesOf,
} from "./answers.rules.ts";
import type { Fields, Json, Shown } from "./answers.rules.ts";
import { namesOf } from "./written.rules.ts";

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
/** People and agents of a shared thread read `reason`, so it says nothing that a tool answered. */
export interface NoAnswer {
  kind: "not_read";
  because: NotRead;
  reason: string;
}

/**
 * What the last look saw. It has only hashes, because the answer can be the content of a mailbox.
 * `lists` are the entries with an ID of each list, in their order.
 */
export const seen = z.object({
  lists: z.record(z.string(), z.array(z.string())),
  marks: z.array(z.string()),
});
export type Seen = z.infer<typeof seen>;

/** A value, a line, or an entry of a list inside another entry, such as a message of a thread. */
interface Part {
  mark: string;
  text: string;
  /** For an entry, the IDs by which a run can know it as its own. */
  names: Array<string>;
  /** The mark of the entry in which it stands. */
  within: string | null;
  /** Remembered, but never new by itself. */
  isQuiet: boolean;
}
/** One line, one value or one entry of a list. */
interface Item {
  /** Null for what only its content tells apart. */
  entry: {
    mark: string;
    ids: Array<string>;
    names: Array<string>;
    list: string;
    rank: number | null;
  } | null;
  whole: string;
  parts: Array<Part>;
}
export interface Contents {
  items: ReadonlyArray<Item>;
  /** One thing alone, as if it stood in a list. A server that gives one text for each email does that. */
  asRow: Item | null;
  /** What the server sent beside that one thing. */
  beside: Array<Item>;
  /** Whether all of it is a sentence such as “No emails found”, or values without an entry. */
  saysNone: boolean;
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
  parts: Array<Part>;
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

/**
 * What can be new in an entry with an ID: its texts, its numbers, and the entries inside it, such as the
 * emails of a thread. Someone who reads an email or sorts it changes a yes, a count, a time or a label,
 * which is a plain text in a list, so these say nothing.
 */
function partsOf(fields: Fields, path: string, ids: Array<string> = []): Array<Part> {
  return fieldsIn(fields).flatMap(([key, value]): Array<Part> => {
    const at = `${path}.${key}`;
    const isItsId = isOwnId(key) || isOtherId(key) || isAddress(key);
    if (isItsId && said(value).some((id) => ids.includes(id))) {
      return [];
    }
    if (isFields(value)) {
      return partsOf(value, at);
    }
    if (Array.isArray(value)) {
      return value.flatMap((entry) => (isFields(entry) ? innerOf(entry, at) : []));
    }
    const isKnown =
      value === null ||
      typeof value === "boolean" ||
      value === "" ||
      momentOf(value) !== null ||
      (typeof value === "number" && (isTime(key) || isCounter(key, value)));
    const text = textIn(value);
    const mark = hash(at, steady(withoutQuery(text)));
    const part = { mark, text: `${key}: ${text}`, names: [], within: null, isQuiet: false };
    return isKnown ? [] : [part];
  });
}
/** An entry inside another one, and what can be new in it. */
function innerOf(entry: Fields, path: string): Array<Part> {
  const ids = idsOf(entry);
  const id = ids.join(" ");
  const text = JSON.stringify(entry);
  const mark = hash(path, id || steady(text));
  return [
    { mark, text, names: namesOf(entry), within: null, isQuiet: false },
    ...(id ? partsOf(entry, `${path}.${id}`, ids) : []).map((part) => ({
      ...part,
      text,
      within: part.within ?? mark,
    })),
  ];
}

const hasList = (value: Json): boolean =>
  Array.isArray(value)
    ? value.length === 0 || value.some(isFields)
    : isFields(value) && Object.values(value).some(hasList);

function rowOf(entry: Json, path: string): Item {
  const whole = textIn(entry);
  const ids = isFields(entry) ? idsOf(entry) : [];
  if (!isFields(entry) || ids.length === 0) {
    const mark = hash(path, steady(whole));
    const part = { mark, text: whole, names: [], within: null, isQuiet: false };
    return { entry: null, whole, parts: [part] };
  }
  const id = ids.join(" ");
  return {
    entry: {
      mark: hash(path, id),
      ids,
      names: namesOf(entry),
      list: hash(path),
      rank: rankOf(entry, ids),
    },
    whole,
    parts: partsOf(entry, `${path}.${id}`, ids),
  };
}

/** `isThing` is whether it stands in something with an ID, whose state someone can wait for. */
interface Around {
  hasList: boolean;
  isThing: boolean;
  now: Date;
}
/**
 * The answer of a tool as single things: the entries of its lists, and each value beside them, except those
 * that only count the entries or say whether that worked.
 */
function itemsOf(value: Json, path: string, around: Around): Array<Item> {
  if (Array.isArray(value)) {
    return value.map((entry) => rowOf(entry, path));
  }
  if (isFields(value)) {
    const isThing = around.isThing || idsOf(value).length > 0;
    return fieldsIn(value).flatMap(([key, inner]) =>
      around.hasList && (isCounter(key, inner) || (!isThing && isAboutSuccess(key)))
        ? []
        : itemsOf(inner, path ? `${path}.${key}` : key, { ...around, isThing }),
    );
  }
  return value === null
    ? []
    : textIn(value)
        .split("\n")
        .filter((line) => /[\p{L}\p{N}]/u.test(line))
        .map((line) => {
          const text = path ? `${path}: ${line}` : line;
          const mark = hash(path, steady(line));
          const isQuiet = isAboutNow(value, around.now);
          const part = { mark, text, names: [], within: null, isQuiet };
          return { entry: null, whole: text, parts: [part] };
        });
}

/** The same can stand there twice, and a third one is new. */
function counted(items: Array<Item>): Array<Item> {
  const times = new Map<string, number>();
  return items.map((item) => ({
    ...item,
    parts: item.parts.map((part) => {
      const count = (times.get(part.mark) ?? 0) + 1;
      times.set(part.mark, count);
      return count === 1 ? part : { ...part, mark: hash(part.mark, String(count)) };
    }),
  }));
}

const NONE = /^\W*(?:no|none|nothing|zero|0)\b[\w ]*[.!]?$/iu;

/** Null when it is too much to be watched. */
export function contentsOf(shown: Shown, now: Date): Contents | null {
  const values = valuesOf(shown);
  const things = values.filter(isFields);
  const [alone] = things.length === 1 && !values.some(Array.isArray) ? things : [];
  // Several are one text for each entry, or the same list in parts.
  const isRow = (value: Json) =>
    isFields(value) && !alone && (idsOf(value).length > 0 || !hasList(value));
  const isList = values.some((value) => Array.isArray(value) || isRow(value));
  const around = { hasList: isList || values.some(hasList), isThing: false, now };
  const items = counted(
    values.flatMap((value) => (isRow(value) ? [rowOf(value, "")] : itemsOf(value, "", around))),
  );
  const [asRow = null] = counted(alone ? [rowOf(alone, "")] : []);
  const others = alone ? values.filter((value) => value !== alone) : [];
  const beside = counted(others.flatMap((value) => itemsOf(value, "", around)));
  const saysNone = values.every((value) => typeof value !== "string" || NONE.test(value.trim()));
  const all = asRow ? [...items, asRow] : items;
  const marks = all.reduce((sum, { parts }) => sum + parts.length + 1, 0);
  return marks > MOST_MARKS
    ? null
    : {
        items,
        asRow,
        beside,
        saysNone,
        isList,
        hasList: around.hasList,
        error: errorIn(values),
      };
}

/** That a look saw a list which stands in nothing. One of its entries can come alone later. */
const WAS_LIST = hash("list");

/** One thing alone also stands there as an entry, because it can be one of a list later. */
const rowsIn = ({ items, asRow }: Contents) => [...items, ...(asRow ? [asRow] : [])];
const entriesOf = (contents: Contents) => rowsIn(contents).flatMap(({ entry }) => entry ?? []);
const hadEntries = ({ lists }: Seen) => Object.values(lists).some((marks) => marks.length > 0);

/**
 * Whether the server said that something went wrong, and not what is there. Beside other values an error
 * can be what someone waits for, so then it only counts in place of entries that were there.
 */
export function isFailed(contents: Contents, before: Seen | null): boolean {
  const isGone = before !== null && hadEntries(before) && entriesOf(contents).length === 0;
  return contents.error === "alone" || (contents.error === "beside" && isGone);
}

const together = (now: Array<string>, older: Array<string> = []) =>
  [...new Set([...now, ...older])].slice(0, MOST_MARKS);

/**
 * What the next look compares with. When no entry of before is there, the answer can have been wrong for
 * a moment, so those stay beside the new ones and do not come again.
 */
export function seenOf(contents: Contents, before: Seen | null): Seen {
  const entries = entriesOf(contents);
  const isList = contents.isList || before?.marks.includes(WAS_LIST);
  const marks = [
    ...(isList ? [WAS_LIST] : []),
    ...rowsIn(contents).flatMap(({ parts }) => parts.map(({ mark }) => mark)),
  ];
  const known = new Set(Object.values(before?.lists ?? {}).flat());
  const isOther = known.size > 0 && !entries.some(({ mark }) => known.has(mark));
  const kept = before && isOther ? before : { lists: {}, marks: [] };
  const now = Object.groupBy(entries, ({ list }) => list);
  const lists = new Set([...Object.keys(now), ...Object.keys(kept.lists)]);
  return {
    lists: Object.fromEntries(
      [...lists].map((list) => [
        list,
        together(now[list]?.map(({ mark }) => mark) ?? [], kept.lists[list]),
      ]),
    ),
    marks: together(marks, kept.marks),
  };
}

/**
 * Older entries that moved up at the end of a list, because others left it. A list that begins with its
 * oldest entry gets new ones there, so in that one they count.
 */
function movedUp(contents: Contents, before: Seen): Set<string> {
  const lists = Object.entries(Object.groupBy(entriesOf(contents), ({ list }) => list));
  return new Set(
    lists.flatMap(([name, list = []]) => {
      const known = new Set(before.lists[name]);
      const marks = list.map(({ mark }) => mark);
      const now = new Set(marks);
      const gone = [...known].filter((mark) => !now.has(mark)).length;
      const [first, last] = [list[0]?.rank ?? null, list.at(-1)?.rank ?? null];
      const isOldestFirst = first !== null && last !== null && first < last;
      const end = marks.findLastIndex((mark) => known.has(mark));
      return end === -1 || isOldestFirst || gone === 0 ? [] : marks.slice(end + 1).slice(-gone);
    }),
  );
}

/** What is there and was not at the last look. What is gone never counts. */
export function changesIn(contents: Contents, before: Seen): Array<Change> {
  const { items, asRow, beside, saysNone, hasList: isListed } = contents;
  const known = new Set([...Object.values(before.lists).flat(), ...before.marks]);
  const isRow =
    asRow !== null &&
    (known.has(WAS_LIST) || (asRow.entry !== null && !known.has(asRow.entry.mark)));
  // “No emails found” in place of a list only says that all are gone.
  if (hadEntries(before) && saysNone && !isListed && !asRow?.entry) {
    return [];
  }
  const moved = movedUp(contents, before);
  return (isRow ? [asRow, ...beside] : items).flatMap((item) => {
    const isAdded = item.entry !== null && !known.has(item.entry.mark);
    if (isAdded && moved.has(item.entry?.mark ?? "")) {
      return [];
    }
    const parts = item.parts.filter(
      ({ mark, within, isQuiet }) =>
        // All of a new entry comes with it.
        !isQuiet && !known.has(mark) && (within === null || known.has(within)),
    );
    return isAdded || parts.length > 0 ? [{ item, isAdded, parts }] : [];
  });
}
