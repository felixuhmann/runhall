import type { TokenCounts } from "@company/shared";
import type { z } from "zod";
import type { usage } from "./events.ts";

/**
 * What came to the total since the word before. Codex says `last` again when an answer has no usage, so
 * that counts only at the start, and when the total went down.
 */
export function counting() {
  let before: z.infer<typeof usage>["total"] | null = null;
  return ({ total, last }: z.infer<typeof usage>): TokenCounts => {
    const known = before;
    before = total;
    const grown = known && {
      inputTokens: total.inputTokens - known.inputTokens,
      cachedInputTokens: total.cachedInputTokens - known.cachedInputTokens,
      cacheWriteInputTokens: total.cacheWriteInputTokens - known.cacheWriteInputTokens,
      outputTokens: total.outputTokens - known.outputTokens,
    };
    const used = grown && Object.values(grown).every((it) => it >= 0) ? grown : last;
    return {
      input: Math.max(0, used.inputTokens - used.cachedInputTokens - used.cacheWriteInputTokens),
      cacheRead: used.cachedInputTokens,
      cacheWrite: used.cacheWriteInputTokens,
      cacheWriteHour: 0,
      output: used.outputTokens,
    };
  };
}
