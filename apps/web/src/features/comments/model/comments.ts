import { replaceMentions } from "@company/shared";
import type { AgentSummary, Issue, IssueComment, Member } from "@company/shared";
import { addressOf, pastedTarget, pathOf, targetOf } from "@/features/editor/model/live-links";
import { issuePath } from "@/features/issues/model/address";
import type { Here } from "@/features/pages/model/address";
import { formDraft } from "@/lib/leaving";
import type { FormDraft } from "@/lib/leaving";

export type Named = IssueComment["mentions"][number];
/** A teammate or an agent. `note` tells two with one name apart. */
export interface Mentionable extends Named {
  note: string;
}
/** Who is mentioned, with the words that stand for them while someone writes, and where. */
interface Mention extends Pick<Named, "kind" | "id"> {
  start: number;
  words: string;
}
/** A part of a text, up to before `end`. */
interface Range {
  start: number;
  end: number;
}
interface CommentText {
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

/** An accent can be a character of its own behind its letter. */
const endsInWord = /[\p{L}\p{N}_]\p{M}*$/u;

/** The name that someone types after `@`, or null while they write something else. */
export function mentionAt(text: string, caret: number) {
  const start = text.lastIndexOf("@", caret - 1);
  const query = text.slice(start + 1, caret);
  if (
    caret === 0 ||
    start === -1 ||
    endsInWord.test(text.slice(0, start)) ||
    /^\s|\n/u.test(query)
  ) {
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

const asMentionable = ({ userId, name, email }: Member) => ({
  kind: "person" as const,
  id: userId,
  name,
  note: email,
});

/** An agent with its face, for the menu. */
const agentToMention = ({ id, name, face, access }: AgentSummary) => ({
  kind: "agent" as const,
  id,
  name,
  face,
  note: access.kind === "private" ? "Only me" : "For everyone",
});

/**
 * Everyone whom a comment can name. Those with one name and one note have a number too, in the order
 * in which they came.
 */
export function mentionables(members: Array<Member>, agents: Array<AgentSummary>) {
  const all = [
    ...members.map(asMentionable),
    ...agents.flatMap((agent) => (agent.canUse ? [agentToMention(agent)] : [])),
  ];
  return all.map((one) => {
    const alike = all.filter(({ name, note }) => name === one.name && note === one.note);
    return alike.length > 1 ? { ...one, note: `${one.note}, ${alike.indexOf(one) + 1}` } : one;
  });
}

/** The words for someone. Of two with one name, the note says which one it is. */
export const wordsFor = ({ id, name, note }: Mentionable, others: Array<Named>) =>
  others.some((other) => other.name === name && other.id !== id)
    ? `@${name} (${note})`
    : `@${name}`;

/** Whether a mention stands there by itself. A letter goes on with a name, and not with a note. */
function stands(text: string, { start, words }: Mention) {
  const goesOn = endsInWord.test(words) ? /^[\p{L}\p{N}\p{M}_]/u : /^\p{M}/u;
  return !endsInWord.test(text.slice(0, start)) && !goesOn.test(text.slice(start + words.length));
}

/** How many characters are the same from the start on, or from the end back. */
function shared(one: string, other: string, isFromEnd: boolean) {
  const most = Math.min(one.length, other.length);
  let count = 0;
  while (
    count < most &&
    (isFromEnd ? one.at(-1 - count) === other.at(-1 - count) : one[count] === other[count])
  ) {
    count += 1;
  }
  return count;
}

/**
 * The draft after one change to its text, with `picked` if someone was just picked. The change took
 * the place of `replaced` in the old text, which is empty if nothing was selected, and ended at
 * `caret`. A mention moves with the words around it. Once something in it changes it is only words,
 * also when the same words stand elsewhere or come back.
 */
export function rewrite(
  { text: before, mentions }: CommentText,
  text: string,
  replaced: Range,
  caret: number,
  picked?: Mention,
): CommentDraft {
  // Without the caret, of two equal names nobody could tell which one was deleted.
  const after = Math.min(shared(before, text, true), text.length - caret);
  const same = shared(
    before.slice(0, before.length - after),
    text.slice(0, text.length - after),
    false,
  );
  const kept = mentions.flatMap((mention) => {
    const end = mention.start + mention.words.length;
    // New words can begin or end like those they replace, and then the texts alone look unchanged.
    if (Math.max(mention.start, replaced.start) < Math.min(end, replaced.end)) {
      return [];
    }
    if (end <= same) {
      return [mention];
    }
    return mention.start >= before.length - after
      ? [{ ...mention, start: mention.start + text.length - before.length }]
      : [];
  });
  return {
    ...newDraft(),
    text,
    mentions: [...kept, ...(picked ? [picked] : [])].filter((mention) => stands(text, mention)),
  };
}

/** What is saved, with `<person:ID>` or `<agent:ID>` for whoever is mentioned. */
export function toStored({ text, mentions }: CommentText): string {
  let body = "";
  let from = 0;
  for (const { kind, id, start, words } of mentions.toSorted(
    (one, other) => one.start - other.start,
  )) {
    body += `${text.slice(from, start)}<${kind}:${id}>`;
    from = start + words.length;
  }
  return body + text.slice(from);
}

/** A saved comment as its author can change it. `all` are those whom a comment can name now. */
export function toTyped(
  { body, mentions: named }: Pick<IssueComment, "body" | "mentions">,
  all: Array<Mentionable>,
): CommentText {
  const mentions: Array<Mention> = [];
  let longer = 0;
  const text = replaceMentions(body ?? "", (kind, id, at) => {
    const one = all.find((it) => it.id === id);
    const name = named.find((it) => it.id === id)?.name;
    if (name === undefined) {
      return undefined;
    }
    const words = one ? wordsFor(one, [...all, ...named]) : `@${name}`;
    mentions.push({ kind, id, start: at + longer, words });
    longer += words.length - `<${kind}:${id}>`.length;
    return words;
  });
  return { text, mentions };
}

/**
 * Each address of an issue, a page, a customer or a routine of this workspace as a link that says what it is called now.
 * Code and what is a link already are found too, and stay as they are.
 */
export const withLinks = (text: string, here: Here): string =>
  text.replaceAll(
    /(`+).*?\1|<[^\s<>]*>|https?:\/\/[^\s()<>`]*[^\s!"'()*,.:;<>?_`]/gsu,
    (address) => {
      const target = pastedTarget(address, here);
      return target ? `<${addressOf(target)}>` : address;
    },
  );

/** The same links as addresses, for a box without them. Code stays as it is here too. */
export const withAddresses = (text: string, workspaceId: string, { origin }: Here): string =>
  text.replaceAll(/(`+).*?\1|<([^\s<>]+)>/gsu, (written, _, link?: string) => {
    const target = targetOf(link ?? "");
    if (!target) {
      return written;
    }
    // Without the list that a click opens it in.
    const { kind } = target;
    return (
      origin +
      (kind === "issue" ? issuePath(workspaceId, target.number) : pathOf(workspaceId, target))
    );
  });

export const commentsIn = ({ activity }: Pick<Issue, "activity">): Array<IssueComment> =>
  activity.flatMap((line) => (line.kind === "comment" ? [line, ...line.replies] : []));

/**
 * What someone writes in each box below an issue and has not sent, by the name of the box. A box that
 * moves or comes back finds its words here. `onChange` hears whether there is any.
 */
export class CommentDrafts {
  /** All of them, for a `LeaveGuard`. Leaving never sends a comment. */
  readonly all: FormDraft;
  readonly #drafts = new Map<string, CommentDraft>();

  constructor(onChange: (isUnsaved: boolean) => void) {
    this.all = formDraft(onChange);
  }

  get = (box: string) => this.#drafts.get(box);

  /** Null when nothing in the box would get lost. */
  set = (box: string, draft: CommentDraft | null) => {
    if (draft) {
      this.#drafts.set(box, draft);
    } else {
      this.#drafts.delete(box);
    }
    const texts = [...this.#drafts.values()].map(({ text }) => text);
    this.all.set(texts.length > 0, texts.join("\n\n"));
  };
}
