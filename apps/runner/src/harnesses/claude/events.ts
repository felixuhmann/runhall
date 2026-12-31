import type { TokenCounts } from "@company/shared";
import { z } from "zod";

/** The kinds of events that a response consists of. The SDK does not export their types. */
const usage = z.object({
  input_tokens: z.number().nullish(),
  cache_creation_input_tokens: z.number().nullish(),
  /** What of the field above stays for an hour. */
  cache_creation: z.object({ ephemeral_1h_input_tokens: z.number().nullish() }).nullish(),
  cache_read_input_tokens: z.number().nullish(),
  output_tokens: z.number().nullish(),
});
export type Used = z.infer<typeof usage>;
/** Each word about an answer has its whole usage so far, but only in the fields that it names. */
export const newest = (before: Used, now: Used): Used => ({
  ...before,
  ...Object.fromEntries(Object.entries(now).filter(([, value]) => (value ?? null) !== null)),
});
export function countsOf(used: Used): TokenCounts {
  const cacheWriteHour = used.cache_creation?.ephemeral_1h_input_tokens ?? 0;
  return {
    input: used.input_tokens ?? 0,
    cacheRead: used.cache_read_input_tokens ?? 0,
    cacheWrite: Math.max(0, (used.cache_creation_input_tokens ?? 0) - cacheWriteHour),
    cacheWriteHour,
    output: used.output_tokens ?? 0,
  };
}
export const streamed = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("message_start"),
    message: z.object({ id: z.string(), model: z.string(), usage }),
  }),
  z.object({
    type: z.literal("content_block_start"),
    content_block: z.union([
      z.object({ type: z.literal("tool_use"), id: z.string(), name: z.string() }),
      z.object({ type: z.string() }),
    ]),
  }),
  z.object({
    type: z.literal("content_block_delta"),
    delta: z.union([
      z.object({ type: z.literal("text_delta"), text: z.string() }),
      z.object({ type: z.literal("input_json_delta"), partial_json: z.string() }),
      z.object({ type: z.string() }),
    ]),
  }),
  z.object({
    type: z.literal("message_delta"),
    delta: z.object({ stop_reason: z.string().nullish() }),
    usage,
  }),
  z.object({ type: z.literal("message_stop") }),
]);
export const toolResults = z.array(
  z.union([
    z.object({
      type: z.literal("tool_result"),
      tool_use_id: z.string(),
      is_error: z.boolean().optional(),
      content: z
        .union([z.string(), z.array(z.object({ type: z.string(), text: z.string().optional() }))])
        .default(""),
    }),
    z.object({ type: z.string() }),
  ]),
);
