import { z } from "zod";
import type { Change } from "./changes.rules.ts";

/** Of what is new, for the model. It can look at the rest itself. */
export const TOLD = { entries: 30, entry: 2000, all: 16_000 };

export interface News {
  /** What tells it apart, for an entry that has an ID. */
  ids: Array<string>;
  text: string;
}

/** Every ID by which something new can be the own work of a run. */
export const namesIn = (changes: ReadonlyArray<Change>): Array<string> =>
  changes.flatMap(({ item, parts }) => [
    ...(item.entry?.names ?? []),
    ...parts.flatMap(({ names }) => names),
  ]);

/**
 * What is new, in words for the model. Left out is only a new entry that a call of a run made, by its own
 * ID. Everything else is news, so a message of someone else is never lost.
 */
export function newsIn(
  changes: ReadonlyArray<Change>,
  isMade: (id: string) => boolean = () => false,
): Array<News> {
  const isOwn = (names: Array<string>) => names.length > 0 && names.every(isMade);
  return changes.flatMap(({ item: { entry, whole }, isAdded, parts }) => {
    const ids = entry?.ids ?? [];
    if (isAdded) {
      return isOwn(entry?.names ?? []) ? [] : { ids, text: whole };
    }
    const left = parts.filter(({ names }) => !isOwn(names));
    const text = [...new Set(left.map((part) => part.text))].join("\n");
    return left.length === 0 ? [] : { ids, text: entry ? `${ids.join(" ")}\n${text}` : text };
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
