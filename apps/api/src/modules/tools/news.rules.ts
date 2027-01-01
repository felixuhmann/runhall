import { z } from "zod";
import { fieldNamed } from "./answers.rules.ts";
import type { Change, Given, Inner, Part } from "./changes.rules.ts";
import type { Proof } from "./written.rules.ts";

/** Of what is new, for the model. It can look at the rest itself. */
export const TOLD = { entries: 30, entry: 2000, all: 16_000 };
/** A text this long is the beginning of a message and not a word that another one begins with too. */
const LEAST_PREVIEW = 20;

/** Whether a call of a run proves this. */
type IsProven = (proof: Proof) => boolean;

/** The proofs that someone put one of these values on the thing. */
const proofsOf = (thing: ReadonlyArray<string>, given: ReadonlyArray<Given>): Array<Proof> =>
  thing.flatMap((id) =>
    given.flatMap(({ field, values }) =>
      values.map((value): Proof => [id, fieldNamed(field), value]),
    ),
  );
const isMade = ({ names }: Pick<Inner, "names">, isProven: IsProven) =>
  names.length > 0 && names.every((name) => isProven([name]));

/** What each thing in which a part stands is called, from the outside in. */
const aroundOf = ({ item }: Change, { within }: Part): Array<Array<string>> => [
  ...item.owners,
  ...(item.entry ? [item.entry.names] : []),
  ...within.map(({ names }) => names),
];

/** Every proof that tells whose work the changes are. */
export const proofsIn = (changes: ReadonlyArray<Change>): Array<Proof> =>
  changes.flatMap((change) => {
    const { entry, owners } = change.item;
    const ownIds = [
      entry?.names ?? [],
      ...change.parts.flatMap(({ part }) => part.within.map(({ names }) => names)),
    ];
    return [
      ...ownIds.flat().map((id): Proof => [id]),
      ...proofsOf(owners.at(-1) ?? [], entry?.given ?? []),
      ...change.parts.flatMap(({ part }) => {
        const around = aroundOf(change, part);
        const inner = part.within.at(-1);
        return [
          ...proofsOf(around.at(-1) ?? [], part.given),
          ...proofsOf(around.at(-2) ?? [], inner?.given ?? []),
        ];
      }),
    ];
  });

const plain = (text: string) => text.replaceAll(/\s+/gu, " ").trim();
/** Whether a text is a preview of one of these, such as the last message of a conversation. */
function isPreview(text: string, of: ReadonlyArray<string>): boolean {
  const start = plain(text.replace(/(?:…|\.{3})\s*$/u, ""));
  const isShortened = start !== plain(text) || start.length >= LEAST_PREVIEW;
  return start !== "" && of.some((one) => one === start || (isShortened && one.startsWith(start)));
}

/** What the messages say that runs made in the same thing. */
function ownTexts(changes: ReadonlyArray<Change>, isProven: IsProven): Array<string> {
  return changes.flatMap(({ item }) => {
    const isOwnItem = item.entry !== null && isMade(item.entry, isProven);
    return item.parts.flatMap(({ within, given }) => {
      const inner = within.at(-1);
      return (inner ? isMade(inner, isProven) : isOwnItem)
        ? given.flatMap(({ values }) => values.map(plain))
        : [];
    });
  });
}

/** What someone else did in one item. Null when the calls of runs prove that all of it is theirs. */
function othersIn(change: Change, own: ReadonlyArray<string>, isProven: IsProven): Change | null {
  const { item, isAdded, parts } = change;
  const isPut = (thing: Array<string> | undefined, given: ReadonlyArray<Given>) =>
    proofsOf(thing ?? [], given).some(isProven);
  const left = parts.filter(({ part, isInNew }) => {
    const around = aroundOf(change, part);
    const inner = part.within.at(-1);
    return inner && isInNew
      ? !isMade(inner, isProven) && !isPut(around.at(-2), inner.given)
      : !isPut(around.at(-1), part.given) &&
          !part.given.some(({ values }) => values.some((value) => isPreview(value, own)));
  });
  if (!item.entry || !isAdded) {
    return left.length > 0 ? { ...change, parts: left } : null;
  }
  if (isMade(item.entry, isProven) || isPut(item.owners.at(-1), item.entry.given)) {
    // Someone can have answered there already.
    const others = left.filter(({ part }) => part.within.length > 0);
    return others.length > 0 ? { item, isAdded: false, parts: others } : null;
  }
  // A conversation that is new, and in which nothing stands that a run did not write.
  const isAllOwn = own.length > 0 && left.length === 0;
  return isAllOwn ? null : change;
}

export interface News {
  /** What tells it apart, for an entry that has an ID. */
  ids: Array<string>;
  text: string;
}

/** The values and the messages of one thing that is read alone are changes of their own. */
const homeOf = ({ item }: Change) =>
  item.owners.length > 0 ? JSON.stringify(item.owners.at(-1)) : "";

/**
 * What is new, in words for the model. Things that belong together come as one. What runs wrote is left out
 * only where a call proves it, so a message of someone else is never lost.
 */
export function newsIn(
  changes: ReadonlyArray<Change>,
  isProven: IsProven = () => false,
): Array<News> {
  const inOne = new Map(
    [...Map.groupBy(changes, homeOf)].map(([home, some]) => [
      home,
      home ? ownTexts(some, isProven) : [],
    ]),
  );
  return changes.flatMap((change) => {
    const own = change.item.entry
      ? ownTexts([change], isProven)
      : (inOne.get(homeOf(change)) ?? []);
    const others = othersIn(change, own, isProven);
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
