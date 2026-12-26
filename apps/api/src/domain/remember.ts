import type { ModelMessage } from "ai";
import { z } from "zod";
import { withoutReasoning } from "./reasoning.ts";
import type { RunEvent, Saved } from "./run.ts";

/** The tool with which an agent changes its note about a person. */
export const REMEMBER = "remember";

/** What the model gets back. `revision` is that of the note afterwards, and 0 while there is none. */
export const remembered = z.object({ isSaved: z.boolean(), revision: z.int(), text: z.string() });
export type Remembered = z.infer<typeof remembered>;

/** Someone who reads a thread, and the versions of the note about them that still exist. */
export interface NoteReader {
  id: string;
  revisions: ReadonlySet<number>;
}

const LEFT_OUT =
  "What this said about the note is not here. Only the person it is about can read it, until they clear it.";
const leftOutInput = z.strictObject({ leftOut: z.literal(true) });

export const isLeftOut = (toolName: string, input: unknown) =>
  toolName === REMEMBER && leftOutInput.safeParse(input).success;

export const isAboutNote = ({ kind, content }: RunEvent) =>
  kind === "result" && content.tool === REMEMBER;

export const hasSeenNote = ({ kind, content }: RunEvent) =>
  kind === "step" && content.note !== null;

/** Another step can use the ID of a call again. */
const nameOf = (step: number, toolCallId: string) => `${step}/${toolCallId}`;

/**
 * Every reader of events gets them through this. What a call said about a note is there only for
 * the person whose words began the run, and only while the version it left exists: clearing the note
 * deletes them all. What the model thought after it had seen that version goes with it. Null stands
 * for everyone, as in a summary.
 */
export function withoutNotes<Row extends Saved & { forId: string }>(
  rows: Array<Row>,
  reader: NoteReader | null,
): Array<Row> {
  const cleared = new Set(
    rows.flatMap(({ event }) => {
      if (event.kind !== "result" || !isAboutNote(event)) {
        return [];
      }
      const { step, toolCallId, output } = event.content;
      const revision = remembered.safeParse(output).data?.revision ?? 0;
      return revision > 0 && !reader?.revisions.has(revision) ? [nameOf(step, toolCallId)] : [];
    }),
  );
  return rows.map((row) => {
    const { event, forId, position } = row;
    const isHidden = (step: number, toolCallId: string) =>
      forId !== reader?.id || cleared.has(nameOf(step, toolCallId));
    if (event.kind === "result" && isAboutNote(event)) {
      const { content } = event;
      const { data } = remembered.safeParse(content.output);
      return data && isHidden(content.step, content.toolCallId)
        ? {
            ...row,
            event: {
              ...event,
              content: { ...content, output: { ...data, revision: 0, text: LEFT_OUT } },
            },
          }
        : row;
    }
    if (event.kind !== "step") {
      return row;
    }
    const { note } = event.content;
    let isThoughtGone = note !== null && !reader?.revisions.has(note);
    const isLeft = (part: { toolName: string; toolCallId: string }) => {
      const isIt = part.toolName === REMEMBER && isHidden(position, part.toolCallId);
      isThoughtGone ||= isIt;
      return isIt;
    };
    const messages = event.content.messages.map((message): ModelMessage => {
      if (message.role === "assistant" && typeof message.content !== "string") {
        const content = message.content.map((part) =>
          part.type === "tool-call" && isLeft(part) ? { ...part, input: { leftOut: true } } : part,
        );
        return { ...message, content };
      }
      // The SDK answers a call with a wrong input inside the step, and quotes that input.
      if (message.role === "tool") {
        const content = message.content.map((part) =>
          part.type === "tool-result" && isLeft(part)
            ? { ...part, output: { type: "text" as const, value: LEFT_OUT } }
            : part,
        );
        return { ...message, content };
      }
      return message;
    });
    const kept = isThoughtGone ? messages.map(withoutReasoning) : messages;
    return { ...row, event: { ...event, content: { ...event.content, messages: kept } } };
  });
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
