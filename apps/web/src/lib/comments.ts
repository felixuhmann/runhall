import { replaceMentions } from "@company/shared";
import type { AgentSummary, Issue, IssueComment, Member } from "@company/shared";
import { issuePath, linkedIssue, pastedIssue } from "./issues.ts";
import { formDraft } from "./leaving.ts";
import { linkedPageId, pagePath, pastedPage } from "./pages.ts";
import type { Here } from "./pages.ts";

export type Named = IssueComment["mentions"][number];
/** A teammate or an agent. `note` tells two with one name apart. */
export interface Mentionable extends Named {
  note: string;
}
/** Who is mentioned, and the words that stand for them while someone writes. */
interface Mention extends Pick<Named, "kind" | "id"> {
  words: string;
}
export interface CommentText {
  text: string;
  mentions: Array<Mention>;
}
/**
 * A comment that is not sent yet. `id` belongs to exactly these words: sending them again makes no
 * second comment, and other words never change one that arrived without an answer.
 */
export interface CommentDraft extends CommentText {
  id: string;
}

export const newDraft = (): CommentDraft => ({ id: crypto.randomUUID(), text: "", mentions: [] });

const inWord = /[\p{L}\p{N}_]/u;

/** The name that someone types after `@`, or null while they write something else. */
export function mentionAt(text: string, caret: number) {
  const start = text.lastIndexOf("@", caret - 1);
  const query = text.slice(start + 1, caret);
  if (caret === 0 || start === -1 || inWord.test(text[start - 1] ?? "") || /^\s|\n/u.test(query)) {
    return null;
  }
  return { start, query };
}

/** Whom to offer for these letters. Null once they can be nobody’s name and are only words. */
export function offered<Person extends { name: string }>(
  letters: string,
  people: Array<Person>,
): Array<Person> | null {
  const matching = people.filter(({ name }) => name.toLowerCase().includes(letters.toLowerCase()));
  return matching.length === 0 && /\s/u.test(letters) ? null : matching;
}

export const asMentionable = ({ userId, name, email }: Member) => ({
  kind: "person" as const,
  id: userId,
  name,
  note: email,
});

/** An agent with its face, for the menu. */
export const agentToMention = ({ id, name, face, access }: AgentSummary) => ({
  kind: "agent" as const,
  id,
  name,
  face,
  note: access.kind === "private" ? "Only me" : "For everyone",
});

/** The words for someone. Of two with one name, the note says which one it is. */
export const wordsFor = ({ id, name, note }: Mentionable, others: Array<Named>) =>
  others.some((other) => other.name === name && other.id !== id)
    ? `@${name} (${note})`
    : `@${name}`;

/** Whether these words end before `next`. A letter goes on with a name, and not with a note. */
const isWhole = (words: string, next = "") => !inWord.test(words.slice(-1)) || !inWord.test(next);

/** Where someone is mentioned. The longest words come first, because others can begin them. */
function placesOf({ text, mentions }: CommentText) {
  const longest = mentions.toSorted((one, other) => other.words.length - one.words.length);
  const places: Array<{ mention: Mention; start: number; end: number }> = [];
  let start = text.indexOf("@");
  while (start !== -1) {
    const from = start;
    const mention = longest.find(
      ({ words }) => text.startsWith(words, from) && isWhole(words, text[from + words.length]),
    );
    const end = from + (mention?.words.length ?? 1);
    if (mention) {
      places.push({ mention, start, end });
    }
    start = text.indexOf("@", end);
  }
  return places;
}

/**
 * The draft with other text, and with `picked` if someone was just picked. Whoever no longer stands
 * in the text is not mentioned from then on, also when their name comes back.
 */
export function rewrite(draft: CommentText, text: string, picked?: Mention): CommentDraft {
  const mentions = picked ? [...draft.mentions, picked] : draft.mentions;
  const standing = new Set(placesOf({ text, mentions }).map(({ mention }) => mention));
  return { ...newDraft(), text, mentions: [...standing] };
}

/** What is saved, with `<person:ID>` or `<agent:ID>` for whoever is mentioned. */
export function toStored(draft: CommentText): string {
  let body = "";
  let from = 0;
  for (const { mention, start, end } of placesOf(draft)) {
    body += `${draft.text.slice(from, start)}<${mention.kind}:${mention.id}>`;
    from = end;
  }
  return body + draft.text.slice(from);
}

/** A saved comment as its author can change it. */
export function toTyped(
  { body, mentions: named }: Pick<IssueComment, "body" | "mentions">,
  members: Array<Mentionable>,
): CommentText {
  const people = [...members, ...named];
  const mentions = named.map(({ kind, id, name }) => {
    const member = members.find((it) => it.id === id);
    return { kind, id, words: member ? wordsFor(member, people) : `@${name}` };
  });
  const words = new Map(mentions.map((it) => [it.id, it.words]));
  return { text: replaceMentions(body ?? "", (_, id) => words.get(id)), mentions };
}

/**
 * Each address of an issue or a page of this workspace as a link that says what it is called now.
 * Code and what is a link already are found too, and stay as they are.
 */
export const withLinks = (text: string, here: Here): string =>
  text.replaceAll(
    /(`+).*?\1|<[^\s<>]*>|https?:\/\/[^\s()<>`]*[^\s!"'()*,.:;<>?_`]/gsu,
    (address) => {
      const [number, pageId] = [pastedIssue(address, here), pastedPage(address, here)];
      return number ? `<issue:${number}>` : pageId ? `<page:${pageId}>` : address;
    },
  );

/** The same links as addresses, for a box without them. Code stays as it is here too. */
export const withAddresses = (text: string, workspaceId: string, { origin }: Here): string =>
  text.replaceAll(/(`+).*?\1|<([^\s<>]+)>/gsu, (written, _, link: string = "") => {
    const [number, pageId] = [linkedIssue(link), linkedPageId(link)];
    return number
      ? origin + issuePath(workspaceId, number)
      : pageId
        ? origin + pagePath(workspaceId, pageId)
        : written;
  });

export const commentsIn = ({ activity }: Pick<Issue, "activity">): Array<IssueComment> =>
  activity.flatMap((line) => (line.kind === "comment" ? [line, ...line.replies] : []));

/**
 * What someone writes in each box below an issue and has not sent, by the name of the box. A box that
 * moves or comes back finds its words here. `onChange` hears whether there is any.
 */
export class CommentDrafts {
  /** All of them, for a `LeaveGuard`. Leaving never sends a comment. */
  readonly all = formDraft();
  readonly #drafts = new Map<string, CommentDraft>();
  readonly #onChange: (isUnsaved: boolean) => void;

  constructor(onChange: (isUnsaved: boolean) => void) {
    this.#onChange = onChange;
  }

  get = (box: string) => this.#drafts.get(box);

  /** Null when nothing in the box would get lost. */
  set = (box: string, draft: CommentDraft | null) => {
    if (draft) {
      this.#drafts.set(box, draft);
    } else {
      this.#drafts.delete(box);
    }
    const [before, now] = [this.all.isUnsaved(), this.#drafts.size > 0];
    this.all.set(now, [...this.#drafts.values()].map(({ text }) => text).join("\n\n"));
    if (now !== before) {
      this.#onChange(now);
    }
  };
}
