import type { TokenCounts, TurnUsage } from "@company/shared";
import type { z } from "zod";
import { countingUsage } from "../usage.ts";
import type { spent, usage, written } from "./events.ts";

/** What the model wrote for one step, and what that cost. */
export interface Words {
  text: string;
  tokens: { input: number; output: number };
}
const NOTHING = { input: 0, output: 0 };
const joined = (...texts: Array<string>) => texts.filter(Boolean).join("\n\n");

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

/** What the model of Codex wrote and used, and which step each part of it belongs to. */
export function openTranscript(model: string, onUsage: (models: TurnUsage) => void) {
  /** Calls that Runhall does not have yet. A draft belongs to the step after all of them. */
  let unsent = 0;
  let text = "";
  let writing = "";
  /** A script of before can still make a call after the final answer. That call leaves the words. */
  let isFinal = false;
  /** The last words that can be the answer, also when a call took them because Codex did not say. */
  let answer = "";
  /** Codex says after each response what it used. A second time means that the model went on. */
  let isAnswerOver = false;
  /** What no step says yet. */
  let tokens = NOTHING;
  const count = counting();
  const addUsage = countingUsage(onUsage);
  let answers = 0;
  /** The one that answers. OpenAI can take another one. */
  let answering = model;

  return {
    answersWith: (name: string) => {
      answering = name;
    },
    /** The model writes on. Returns the draft, or null while a step before it is still to come. */
    write: (more: string) => {
      writing += more;
      return unsent === 0 ? joined(text, writing) : null;
    },
    /** The model has written this. */
    add: ({ text: said, phase }: z.infer<typeof written>["item"]) => {
      writing = "";
      text = joined(text, said);
      isFinal = phase === "final_answer";
      answer = phase === "commentary" ? "" : said;
      isAnswerOver = false;
    },
    /** Codex says what it used. Only that of this turn counts for it. */
    spend: (used: z.infer<typeof spent>["tokenUsage"], isOfTurn: boolean) => {
      const now = count(used);
      if (!isOfTurn) {
        return;
      }
      answers += 1;
      addUsage(String(answers), answering, now);
      answer = isAnswerOver ? "" : answer;
      isAnswerOver = true;
      const input = now.input + now.cacheRead + now.cacheWrite;
      tokens = { input: tokens.input + input, output: tokens.output + now.output };
    },
    /** A call begins. It takes all that the model wrote before it. */
    beginCall: (): Words => {
      const words = { text: isFinal ? "" : text, tokens };
      text = isFinal ? text : "";
      tokens = NOTHING;
      unsent += 1;
      return words;
    },
    /** Runhall has the call. */
    callSent: () => {
      unsent -= 1;
    },
    /** Runhall never gets the call. The words before it belong to the next step. */
    dropCall: (words: Words) => {
      unsent -= 1;
      text = joined(words.text, text);
      tokens = {
        input: tokens.input + words.tokens.input,
        output: tokens.output + words.tokens.output,
      };
    },
    /** The last step. */
    last: (): Words => ({ text: text || answer, tokens }),
    /** What came before a failure and has no step yet. */
    rest: (): Words => ({ text, tokens }),
    /** What no step says yet, once. Null when that is nothing. */
    takeCost: () => {
      const cost = tokens;
      tokens = NOTHING;
      return cost.input + cost.output > 0 ? cost : null;
    },
  };
}
export type Transcript = ReturnType<typeof openTranscript>;
