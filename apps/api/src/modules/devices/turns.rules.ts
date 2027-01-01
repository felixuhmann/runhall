import { isDeepStrictEqual } from "node:util";
import type {
  LanguageModelV4CallOptions,
  LanguageModelV4Prompt,
  LanguageModelV4StreamPart,
} from "@ai-sdk/provider";
import { MAC } from "@company/shared";
import type { DeviceModel, TurnPart } from "@company/shared";
import type { Seen } from "../runs/pictures.schemas.ts";
import { howToShow } from "../runs/pictures.text.ts";
import type { ContentOf } from "../runs/runs.schemas.ts";

/** The last event and the note about the person that a request had. */
export type Read = Pick<ContentOf<"step">, "seen" | "note">;

export type StepPart = Extract<TurnPart, { kind: "step" }>;
/** It only says what an answer cost whose calls came before. */
export const isCost = ({ text, calls, isLast }: StepPart) => !isLast && !text && calls.length === 0;
export type Cost = DeviceModel & { tokens: { input: number; output: number } };

/** What the harness says about a call that it makes with a tool of its own. */
export type Word = Extract<TurnPart, { kind: "asks" | "did" }>;
export const isWord = (part: TurnPart): part is Word => part.kind === "asks" || part.kind === "did";

/** What a new turn begins with. */
export interface Session {
  /** Whether the harness has its own tools. */
  own: boolean;
  /** The session of the harness that ended with the last answer in the thread. */
  from: string | null;
  /** Those that no model has seen yet. */
  pictures: Array<Seen>;
  read: Read;
}

/** One beside the work in the thread. */
export const ASIDE: Session = {
  own: false,
  from: null,
  pictures: [],
  read: { seen: 0, note: null },
};

export const withoutSystem = (prompt: LanguageModelV4Prompt) =>
  prompt.filter(({ role }) => role !== "system");

/**
 * The results that a request adds to the turn. Null when it brings anything else, such as a message
 * or a summary, or when something before the last step has changed.
 */
export function onlyAnswers(
  turn: { prompt: LanguageModelV4Prompt; last: Set<string>; isOver: boolean },
  prompt: LanguageModelV4Prompt,
): Map<string, unknown> | null {
  const before = turn.prompt.length;
  const [reply, ...added] = prompt.slice(before);
  if (
    turn.isOver ||
    reply?.role !== "assistant" ||
    !isDeepStrictEqual(prompt.slice(0, before), turn.prompt)
  ) {
    return null;
  }
  const answers = new Map<string, unknown>();
  for (const message of added) {
    if (message.role !== "tool") {
      return null;
    }
    for (const part of message.content) {
      if (part.type === "tool-result") {
        answers.set(part.toolCallId, part.output);
      }
    }
  }
  return isDeepStrictEqual(new Set(answers.keys()), turn.last) ? answers : null;
}

/** Results are told apart by their call, so a harness that uses an ID again would mix them up. */
export const repeatsCall = (before: Set<string>, { calls }: StepPart) =>
  calls.some(({ callId }) => before.has(callId)) ||
  new Set(calls.map(({ callId }) => callId)).size < calls.length;

/** In the shape that `requestModel` knows from an endpoint that fails while it answers. */
export const failures = {
  retry: { code: 503, message: "The device did not finish" },
  failed: { code: 400, message: "The device could not do this" },
  too_long: { code: 413, message: "The request is too long" },
};
export type Failure = keyof typeof failures;

/** What a device needs to begin a turn. */
export function beginOf(
  conversationId: string,
  { harness, model }: DeviceModel,
  { prompt, tools = [] }: LanguageModelV4CallOptions,
  { own, from, pictures }: Session,
) {
  const messages = withoutSystem(prompt);
  const news = messages.findLastIndex(({ role }) => role === "assistant") + 1;
  return {
    conversationId,
    harness,
    model,
    instructions: prompt
      .flatMap((message) => (message.role === "system" ? [message.content] : []))
      .join("\n"),
    prompt: messages,
    pictures: pictures.map(({ tool, fileId }) => ({ tool, fileId })),
    own,
    resume: from !== null && news < messages.length ? { session: from, from: news } : null,
    tools: tools.flatMap((tool) =>
      tool.type === "function" && tool.name !== MAC
        ? [
            {
              name: tool.name,
              description:
                (tool.description ?? "") + (harness === "codex" ? howToShow(tool.name) : ""),
              inputSchema: tool.inputSchema,
            },
          ]
        : [],
    ),
  };
}

export const finishOf = ({ calls, tokens }: StepPart): LanguageModelV4StreamPart => ({
  type: "finish",
  finishReason: { unified: calls.length ? "tool-calls" : "stop", raw: undefined },
  usage: {
    inputTokens: {
      total: tokens.input ?? undefined,
      noCache: undefined,
      cacheRead: undefined,
      cacheWrite: undefined,
    },
    outputTokens: { total: tokens.output ?? undefined, text: undefined, reasoning: undefined },
  },
});
