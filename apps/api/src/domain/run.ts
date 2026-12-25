import type { ConversationEvent, PauseReason, Reply } from "@company/shared";
import { modelMessageSchema } from "ai";
import type { AssistantModelMessage, ModelMessage, ToolModelMessage } from "ai";
import { z } from "zod";
import { lookupOf } from "./lookup.ts";

export const STEP_LIMIT = 500;
/** How often a run may change hands without a new step before it counts as the cause. */
export const CLAIM_LIMIT = 5;

const text = z.object({ text: z.string() });

/** What an event keeps. PostgreSQL returns it as unknown JSON. */
const runEvent = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("question"), content: text }),
  z.object({
    kind: z.literal("step"),
    content: z.object({
      /** The whole reply and its tool results, as later requests repeat them. */
      messages: z.array(modelMessageSchema),
      model: z.string(),
      instructions: z.int(),
      tokens: z.object({ input: z.number().nullable(), output: z.number().nullable() }),
      /** What the endpoint says it charged. */
      cost: z.number().nullable(),
      milliseconds: z.number(),
      claim: z.int(),
    }),
  }),
  /** The text of a step that Stop cut off. */
  z.object({ kind: z.literal("stopped"), content: text }),
]);
export type Draft = Reply;
export type Reason = PauseReason;
export type RunEvent = z.infer<typeof runEvent>;
export type Step = Extract<RunEvent, { kind: "step" }>["content"];

export const readEvent = (stored: { kind: string; content: unknown }): RunEvent =>
  runEvent.parse(stored);

/** Why a run must not continue, given its own events and the number of the claim that has it. */
export function reasonToPause(events: Array<RunEvent>, claim: number): PauseReason | null {
  const steps = events.filter((event) => event.kind === "step");
  if (steps.length >= STEP_LIMIT) {
    return "too_many_steps";
  }
  return claim - (steps.at(-1)?.content.claim ?? 0) > CLAIM_LIMIT ? "worker_lost" : null;
}

export const toMessages = (events: Array<RunEvent>): Array<ModelMessage> =>
  events.flatMap(({ kind, content }): Array<ModelMessage> => {
    if (kind === "step") {
      return content.messages;
    }
    return [{ role: kind === "question" ? "user" : "assistant", content: content.text }];
  });

type Part = Exclude<(AssistantModelMessage | ToolModelMessage)["content"], string>[number];

export function toScreen(position: number, { kind, content }: RunEvent): ConversationEvent {
  if (kind !== "step") {
    return { position, kind, text: content.text };
  }
  const parts = content.messages.flatMap((message): Array<Part> => {
    if (typeof message.content === "string") {
      return [{ type: "text", text: message.content }];
    }
    return message.role === "assistant" || message.role === "tool" ? message.content : [];
  });
  const results = new Map(
    parts.flatMap((part) => (part.type === "tool-result" ? [[part.toolCallId, part.output]] : [])),
  );
  return {
    position,
    kind,
    text: parts.map((part) => (part.type === "text" ? part.text : "")).join(""),
    lookups: parts.flatMap((part) => {
      if (part.type !== "tool-call") {
        return [];
      }
      const output = results.get(part.toolCallId);
      return lookupOf(part, output && "value" in output ? output.value : null) ?? [];
    }),
  };
}
