import { z } from "zod";

const tokens = z.object({
  /** With what came from the cache and went into it. */
  inputTokens: z.number(),
  cachedInputTokens: z.number(),
  cacheWriteInputTokens: z.number(),
  /** With what the model thought. */
  outputTokens: z.number(),
});
/** Of the whole thread, and of its last answer. */
export const usage = z.object({ total: tokens, last: tokens });
export const started = z.object({ thread: z.object({ id: z.string() }), model: z.string() });
export const rerouted = z.object({ threadId: z.string(), toModel: z.string() });
export const turnStarted = z.object({ turn: z.object({ id: z.string() }) });
export const delta = z.object({ delta: z.string() });
export const written = z.object({
  item: z.object({
    type: z.literal("agentMessage"),
    text: z.string(),
    phase: z.string().nullable(),
  }),
});
export const patched = z.object({ itemId: z.string(), changes: z.unknown() });
export const spent = z.object({ threadId: z.string(), turnId: z.string(), tokenUsage: usage });
export const toolAsks = z.object({
  callId: z.string(),
  tool: z.string(),
  arguments: z.record(z.string(), z.json()),
});
export const completed = z.object({
  turn: z.object({
    status: z.string(),
    error: z
      .object({
        message: z.string(),
        codexErrorInfo: z
          .union([
            z.string(),
            z.record(z.string(), z.object({ httpStatusCode: z.number().nullish() }).loose()),
          ])
          .nullish(),
      })
      .nullish(),
  }),
});
export type EndedTurn = z.infer<typeof completed>["turn"];
