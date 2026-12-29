import { MODEL_NAME_LIMIT } from "@company/shared";
import type { TokenCounts, TurnUsage } from "@company/shared";

const NONE: TokenCounts = { input: 0, cacheRead: 0, cacheWrite: 0, cacheWriteHour: 0, output: 0 };

const plus = (one: TokenCounts, other: TokenCounts): TokenCounts => ({
  input: one.input + other.input,
  cacheRead: one.cacheRead + other.cacheRead,
  cacheWrite: one.cacheWrite + other.cacheWrite,
  cacheWriteHour: one.cacheWriteHour + other.cacheWriteHour,
  output: one.output + other.output,
});

/**
 * Adds up what a turn uses of a plan, and says the whole whenever an answer used more. It begins with
 * nothing, so that Runhall also takes what comes after the turn is over there.
 */
export function countingUsage(say: (models: TurnUsage) => void) {
  const answers = new Map<string, { model: string; tokens: TokenCounts }>();
  say([]);
  /** Says what an answer used so far. That takes the place of what was said about it before. */
  return (id: string, model: string, tokens: TokenCounts) => {
    answers.set(id, { model: model.slice(0, MODEL_NAME_LIMIT), tokens });
    say(
      [...Map.groupBy(answers.values(), (it) => it.model)].map(([name, all]) => ({
        model: name,
        ...all.reduce((sum, it) => plus(sum, it.tokens), NONE),
      })),
    );
  };
}
