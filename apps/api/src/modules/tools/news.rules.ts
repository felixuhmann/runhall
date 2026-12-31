import { z } from "zod";
import type { Change, Inner, Item } from "./changes.rules.ts";

/** Of what is new, for the model. It can look at the rest itself. */
export const TOLD = { entries: 30, entry: 2000, all: 16_000 };
/** Of the fields that differ between two looks, so many are named. */
const NAMED_FIELDS = 5;

/** Whether a run of a routine wrote what has these IDs, and whether it made it. */
type OwnOf = (ids: ReadonlyArray<string>) => "made" | "touched" | null;

/** Lists of what someone puts on a thing, and not of what happens in it. */
const PUT_ON =
  /(?:label|tag|categor|assignee|member|attendee|participant|recipient|follower|watcher|subscriber|reviewer|owner|relation|dependenc|link|milestone|reaction)/iu;

/**
 * Whether a run did this itself. It made it, or it put it on something, such as a label on an issue.
 * What it only changed is still new to whoever has not seen it.
 */
function isOwnEntry(own: OwnOf, { ids, list }: Omit<Inner, "mark">, owners: Item["owners"]) {
  const its = own(ids);
  const isIn = owners.some((around) => own(around) !== null);
  return its === "made" || (isIn && (its === "touched" || PUT_ON.test(list)));
}

/** What someone else did in one item. Null when a run did all of it. */
function othersIn({ item, isAdded, parts }: Change, own: OwnOf): Change | null {
  const { entry, owners } = item;
  const around = entry ? [...owners, entry.ids] : owners;
  const isOwnPart = ({ part, added }: Change["parts"][number]) => {
    const last = part.within.at(-1);
    if (added) {
      return isOwnEntry(own, added, around);
    }
    return last ? own(last.ids) !== null : around.some((ids) => own(ids) !== null);
  };
  if (!entry || !isAdded) {
    const left = parts.filter((one) => !isOwnPart(one));
    return left.length > 0 ? { item, isAdded, parts: left } : null;
  }
  const lists = Map.groupBy(
    parts.filter(({ added }) => added !== null),
    ({ part }) => part.field,
  );
  // A list in which something is from a run has what runs and others write, such as emails.
  const shared = [...lists.values()].filter((list) =>
    list.some(({ added }) => added !== null && own(added.ids) === "made"),
  );
  const isOwn = isOwnEntry(own, entry, owners);
  if (!isOwn && (shared.length === 0 || own(entry.ids) === "touched")) {
    return { item, isAdded, parts };
  }
  const left = shared.flat().filter((one) => !isOwnPart(one));
  return left.length > 0 ? { item, isAdded: isOwn ? false : isAdded, parts: left } : null;
}

/** Every ID that says whose work the changes are. */
export const idsIn = (changes: ReadonlyArray<Change>) => [
  ...new Set(
    changes.flatMap(({ item, parts }) => [
      ...(item.entry?.ids ?? []),
      ...item.owners.flat(),
      ...parts.flatMap(({ part }) => part.within.flatMap(({ ids }) => ids)),
    ]),
  ),
];

export interface News {
  /** What tells it apart, for an entry that has an ID. */
  ids: Array<string>;
  text: string;
}

/** What others did, in words for the model. Things that belong together come as one. */
export const newsIn = (changes: ReadonlyArray<Change>, own: OwnOf = () => null): Array<News> =>
  changes.flatMap((change) => {
    const others = othersIn(change, own);
    if (!others) {
      return [];
    }
    const { item, isAdded, parts } = others;
    const ids = item.entry?.ids ?? [];
    const texts = [...new Set(parts.map(({ part }) => part.text))].join("\n");
    return {
      ids,
      text: isAdded ? item.whole : item.entry ? `${ids.join(" ")}\n${texts}` : texts,
    };
  });

const FIELD_NAME = /^[a-z][A-Za-z0-9_]{0,30}$/u;
/**
 * The fields that had another value a moment ago. It is only their names, because a teammate can read
 * what the agent hears. What is in another place of the answer has none.
 */
export const fieldsIn = (changes: ReadonlyArray<Change>): Array<string> =>
  [
    ...new Set(
      changes.flatMap(({ isAdded, parts }) =>
        isAdded ? [] : parts.flatMap(({ part, added }) => (added ? [] : (part.field ?? []))),
      ),
    ),
  ]
    .filter((name) => FIELD_NAME.test(name))
    .slice(0, NAMED_FIELDS);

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
