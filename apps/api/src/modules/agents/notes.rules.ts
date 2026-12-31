import type { ModelMessage } from "ai";
import { z } from "zod";
import { withoutReasoning } from "../runs/reasoning.rules.ts";
import type { RunEvent, Saved } from "../runs/history.rules.ts";

/** The tool with which an agent changes its note about a person. */
export const REMEMBER = "remember";

/** What the model gets back. `revision` is that of the note afterwards, and 0 while there is none. */
export const remembered = z.object({ isSaved: z.boolean(), revision: z.int(), text: z.string() });
export type Remembered = z.infer<typeof remembered>;

const LEFT_OUT = "What this said about the note is not here.";
const leftOutInput = z.strictObject({ leftOut: z.literal(true) });

export const isLeftOut = (toolName: string, input: unknown) =>
  toolName === REMEMBER && leftOutInput.safeParse(input).success;

export const isAboutNote = ({ kind, content }: RunEvent) =>
  kind === "result" && content.tool === REMEMBER;

/** What a call gives back when the note was cleared between its request and its turn. */
export const CLEARED: Remembered = {
  isSaved: false,
  revision: 0,
  text: "The note was cleared before this ran. Nothing was saved.",
};

/**
 * An event without what it says about a note: the input and the result of each call, what the model
 * thought once it knew the note, and the session of a harness that still has it. Clearing stores events like this. Everyone but the person whose
 * words began the run gets them like this anyway.
 */
export function withoutNote(event: RunEvent): RunEvent {
  if (event.kind === "result" && isAboutNote(event)) {
    const { content } = event;
    const { data } = remembered.safeParse(content.output);
    return data
      ? {
          ...event,
          content: { ...content, output: { ...data, revision: 0, text: LEFT_OUT } },
        }
      : event;
  }
  if (event.kind !== "step") {
    return event;
  }
  let hasThought = event.content.note !== null;
  const messages = event.content.messages.map((message): ModelMessage => {
    if (message.role === "assistant" && typeof message.content !== "string") {
      const content = message.content.map((part) => {
        if (part.type !== "tool-call" || part.toolName !== REMEMBER) {
          return part;
        }
        hasThought = true;
        return { ...part, input: { leftOut: true } };
      });
      return { ...message, content };
    }
    // The SDK answers a call with a wrong input inside the step, and quotes that input.
    if (message.role === "tool") {
      const content = message.content.map((part) =>
        part.type === "tool-result" && part.toolName === REMEMBER
          ? { ...part, output: { type: "text" as const, value: LEFT_OUT } }
          : part,
      );
      return { ...message, content };
    }
    return message;
  });
  return {
    ...event,
    content: {
      ...event.content,
      ...("session" in event.content && hasThought && { session: null }),
      note: null,
      messages: hasThought ? messages.map(withoutReasoning) : messages,
    },
  };
}

/** The newest version of the note that a request shows, given the one it begins with. */
export function newestShown(rows: Array<Saved>, first: number | null): number | null {
  const revisions = rows.flatMap(({ event }) =>
    event.kind === "result" && isAboutNote(event)
      ? (remembered.safeParse(event.content.output).data?.revision ?? 0)
      : [],
  );
  return Math.max(first ?? 0, ...revisions) || null;
}
