import type { MentionChoice } from "@company/shared";

const begins = (text: string, name: string) =>
  text.startsWith("@" + name) && !/^\S/u.test(text.slice(name.length + 1));

/** Whether a message still goes to the one that was picked for it. Only agents get one in Only me. */
export const isFor = (text: string, { kind, name }: MentionChoice, isShared: boolean) =>
  (isShared || kind === "agent") && begins(text, name);

/**
 * Whom to offer after `@`: those whose name has these letters, or whose full name begins a longer
 * text, for example a pasted one. Nobody is offered the agent they are writing to that way.
 */
export function offeredFor(
  text: string,
  choices: Array<MentionChoice>,
  agentId: string,
): Array<MentionChoice> {
  const letters = text.slice(1).toLowerCase();
  const matching = choices.filter(({ name }) => name.toLowerCase().includes(letters));
  if (matching.length > 0) {
    return matching;
  }
  const named = choices.filter(({ name }) => begins(text, name));
  const longest = Math.max(...named.map(({ name }) => name.length));
  const closest = named.filter(({ name }) => name.length === longest);
  return closest.some(({ id }) => id === agentId) ? [] : closest;
}

/** The text once someone is picked, with what stood after their full name. */
export const addressedTo = ({ name }: MentionChoice, text: string) =>
  "@" + name + " " + (begins(text, name) ? text.slice(name.length + 1).trimStart() : "");
