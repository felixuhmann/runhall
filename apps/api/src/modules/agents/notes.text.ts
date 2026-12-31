import type { Placed } from "../runs/compaction.text.ts";
import { NOTE } from "../runs/history.rules.ts";

/**
 * Puts the note about a person right before the words with which they began the run. A summary can
 * have replaced these, and then the note stands before what is left from after them, at the latest
 * before that summary. It is added to a request only, after the choice of what to summarize, so that
 * no summary contains it.
 */
export function withNote(
  messages: Array<Placed>,
  position: number,
  note: { person: string; text: string },
): Array<Placed> {
  const { person, text } = note;
  const own = messages.findIndex((message) => message.position === position);
  const start = own < 0 ? messages.findIndex((message) => message.position > position) : own;
  const content = `${NOTE}This is your note about ${person}. It says how ${person} likes to work. What ${person} writes now counts more. Do not repeat it in a thread others can read.\n\n${text}`;
  return messages.toSpliced(start, 0, {
    role: "user",
    content,
    position,
  });
}
