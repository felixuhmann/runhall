import { z } from "zod";

/** The input of a call as it is kept, for comparing it with another one. */
export const exactInput = (input: unknown) => z.json().parse(input) ?? {};

/** What a card keeps about whom or what its call reaches. */
export const approvedPlan = z.union([
  z.object({
    readers: z.object({ readerIds: z.array(z.uuid()), roleIds: z.array(z.uuid()) }).nullable(),
  }),
  z.object({ ids: z.array(z.uuid()) }),
]);

/** The call of a card. `call` counts the calls of its step from 1. */
export const cardOf = z.object({
  requestId: z.uuid(),
  step: z.int(),
  call: z.int(),
  tool: z.string(),
});

/** Someone decided. An allowed call has not run yet. */
export const decided = cardOf.extend({
  by: z.uuid(),
  /** The person that an agent works for which answered. Null when a person decided. */
  for: z.uuid().nullable(),
  /** The routine that caused the answer of an agent. Null when a person decided or asked for it. */
  routineId: z.uuid().nullable(),
  decision: z.discriminatedUnion("kind", [
    z.object({
      kind: z.literal("answer"),
      answers: z.array(z.object({ question: z.string(), text: z.string() })),
    }),
    z.object({ kind: z.literal("handed_back") }),
    z.object({ kind: z.literal("allow") }),
    z.object({ kind: z.literal("decline"), reason: z.string().nullable() }),
  ]),
});
/** An allowed call was handled. Without `hasRun`, the output says why it never will. */
export const made = cardOf.extend({
  toolCallId: z.string(),
  by: z.uuid(),
  hasRun: z.boolean(),
  output: z.json(),
});
/** Nobody decides about it any more. */
export const closed = cardOf.extend({
  because: z.enum(["message", "stopped", "device_changed", "expired"]),
});

/**
 * Whether the agent asked someone by name. What it called the tool with says so, because the card
 * forgets a person who left.
 */
export const isForPerson = (input: unknown) =>
  z.object({ person: z.string().optional() }).parse(input).person !== undefined;
