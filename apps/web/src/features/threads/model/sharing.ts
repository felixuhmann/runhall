import { THREAD_NAME_LENGTH } from "@company/shared";
import type { ShareInput, SharePreview } from "@company/shared";

type Message = SharePreview["messages"][number];

/** What someone decided about a message, and what it said then. */
export type Decisions = ReadonlyMap<number, { text: string; isIncluded: boolean }>;

export const decideAll = (messages: Array<Message>, isIncluded: boolean): Decisions =>
  new Map(messages.map(({ position, text }) => [position, { text, isIncluded }]));

/** Whether a message is new or says something else since. Then it stays out until someone looks. */
export const isUndecided = (decisions: Decisions, { position, text }: Message) =>
  decisions.get(position)?.text !== text;

export const isIncluded = (decisions: Decisions, message: Message) =>
  !isUndecided(decisions, message) && decisions.get(message.position)?.isIncluded === true;

/** The messages that the copy would have. One without words needs a chosen file. */
export const publishedIn = (
  { messages }: SharePreview,
  decisions: Decisions,
  files: ReadonlySet<string>,
) =>
  messages.filter(
    (message) =>
      isIncluded(decisions, message) &&
      (message.text !== "" || message.files.some(({ id }) => files.has(id))),
  );

/** What the copy would have, and the name that it gives the new thread. Null when it is empty. */
export function chosenIn(
  preview: SharePreview,
  decisions: Decisions,
  files: ReadonlySet<string>,
): (Omit<ShareInput, "id"> & { name: string }) | null {
  const { messages, review, agent } = preview;
  const published = publishedIn(preview, decisions, files);
  const chosen = published.flatMap((message) => message.files.filter(({ id }) => files.has(id)));
  const [first] = published;
  return first
    ? {
        agentId: agent.id,
        review,
        leftOut: messages
          .filter((message) => !isIncluded(decisions, message))
          .map(({ position }) => position),
        files: [...new Set(chosen.map(({ id }) => id))],
        // PostgreSQL counts whole characters.
        name: Array.from(first.text || (first.files.find(({ id }) => files.has(id))?.name ?? ""))
          .slice(0, THREAD_NAME_LENGTH)
          .join(""),
      }
    : null;
}
