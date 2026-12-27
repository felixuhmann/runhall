import { replaceMentions } from "@company/shared";
import type { Issue, IssueComment } from "@company/shared";

export interface Named {
  userId: string;
  name: string;
}
/** What someone writes, with `@Name` for each of `picks`, who stand in the order of the text. */
export interface CommentText {
  text: string;
  picks: Array<Named>;
}
/** A comment that is not sent yet. `id` is the same for every try, so that they make one comment. */
export interface CommentDraft extends CommentText {
  id: string;
}

export const newDraft = (): CommentDraft => ({ id: crypto.randomUUID(), text: "", picks: [] });

const inWord = /[\p{L}\p{N}_]/u;

/** The name that someone types after `@`, or null while they write something else. */
export function mentionAt(text: string, caret: number) {
  const start = text.lastIndexOf("@", caret - 1);
  const letters = text.slice(start + 1, caret);
  if (
    caret === 0 ||
    start === -1 ||
    inWord.test(text[start - 1] ?? "") ||
    /^\s|\n/u.test(letters)
  ) {
    return null;
  }
  return { start, letters };
}

/** Whom to offer for these letters. Null once they can be nobody’s name and are only words. */
export function offered<Person extends Named>(
  letters: string,
  people: Array<Person>,
): Array<Person> | null {
  const matching = people.filter(({ name }) => name.toLowerCase().includes(letters.toLowerCase()));
  return matching.length === 0 && /\s/u.test(letters) ? null : matching;
}

/** Where the picks stand. The first `@Name` belongs to the first pick with that name. */
function placesOf({ text, picks }: CommentText) {
  const left = picks.toSorted((one, other) => other.name.length - one.name.length);
  const places: Array<Named & { start: number; end: number }> = [];
  for (let start = text.indexOf("@"); start !== -1; start = text.indexOf("@", start + 1)) {
    const index = left.findIndex(
      ({ name }) =>
        text.startsWith(name, start + 1) && !inWord.test(text[start + 1 + name.length] ?? ""),
    );
    const [pick] = index === -1 ? [] : left.splice(index, 1);
    if (pick) {
      places.push({ ...pick, start, end: start + 1 + pick.name.length });
    }
  }
  return places;
}

/** Puts a name where someone typed `@` and some letters, and tells where to write on. */
export function withPick(
  draft: CommentText,
  { start, letters }: { start: number; letters: string },
  { userId, name }: Named,
): CommentText & { caret: number } {
  const places = placesOf(draft);
  const isBefore = (place: { start: number }) => place.start < start;
  const rest = draft.text.slice(start + 1 + letters.length);
  const words = `@${name}`;
  return {
    text: `${draft.text.slice(0, start)}${words}${/^\s/u.test(rest) ? "" : " "}${rest}`,
    picks: [
      ...places.filter(isBefore),
      { userId, name },
      ...places.filter((place) => !isBefore(place)),
    ].map((pick) => ({ userId: pick.userId, name: pick.name })),
    caret: start + words.length + 1,
  };
}

/** What is saved, with `<person:ID>` for whoever was picked and is still named. */
export function toStored(draft: CommentText): string {
  let body = "";
  let from = 0;
  for (const { userId, start, end } of placesOf(draft)) {
    body += `${draft.text.slice(from, start)}<person:${userId}>`;
    from = end;
  }
  return body + draft.text.slice(from);
}

/** A saved comment as its author can change it. */
export function toTyped(body: string, mentions: Array<Named>): CommentText {
  const picks: Array<Named> = [];
  const text = replaceMentions(body, (userId) => {
    const name = mentions.find((person) => person.userId === userId)?.name ?? "";
    picks.push({ userId, name });
    return `@${name}`;
  });
  return { text, picks };
}

export const commentsIn = ({ activity }: Pick<Issue, "activity">): Array<IssueComment> =>
  activity.flatMap((line) => (line.kind === "comment" ? [line, ...line.replies] : []));

/**
 * What someone writes in each box below an issue and has not sent, by the name of the box. A box that
 * moves or comes back finds its words here. `onChange` hears whether there is any.
 */
export class CommentDrafts {
  readonly #drafts = new Map<string, CommentDraft>();
  readonly #onChange: (isUnsaved: boolean) => void;

  constructor(onChange: (isUnsaved: boolean) => void) {
    this.#onChange = onChange;
  }

  get = (box: string) => this.#drafts.get(box);

  /** Null when nothing in the box would get lost. */
  set = (box: string, draft: CommentDraft | null) => {
    const before = this.isUnsaved();
    if (draft) {
      this.#drafts.set(box, draft);
    } else {
      this.#drafts.delete(box);
    }
    if (this.isUnsaved() !== before) {
      this.#onChange(!before);
    }
  };

  isUnsaved = () => this.#drafts.size > 0;

  unsavedText = () => [...this.#drafts.values()].map(({ text }) => text).join("\n\n");

  /** Leaving never sends a comment. */
  flush = () => Promise.resolve(!this.isUnsaved());

  saveLast = () => !this.isUnsaved();
}
