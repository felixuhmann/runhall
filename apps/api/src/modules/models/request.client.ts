import { setTimeout as sleep } from "node:timers/promises";
import type { PickedModel, ThreadModel, Lookup, Reply } from "@company/shared";
import type { LanguageModel, ModelMessage, TextStreamPart, ToolSet } from "ai";
import { APICallError, isStepCount, streamText } from "ai";
import { isPermanentGuardedFetchError } from "guarded-fetch";
import { z } from "zod";
import type { Step } from "../runs/runs.schemas.ts";
import { lookupOf } from "../tools/results.text.ts";
import { reportedCost } from "./endpoint.client.ts";

export interface ModelInUse {
  picked: PickedModel;
  /** What its provider is called. */
  provider: string;
  model: LanguageModel;
  contextWindow: number | null;
  readsPictures: boolean;
  /** How long it may send nothing, in milliseconds. */
  silence: number;
}

/** How often the person sees new text, and how soon a run notices that it has to stop. */
export const TICK_MS = 500;

/** Characters in one reply, thinking included. Far above what models write unless they are stuck. */
export const REPLY_LIMIT = 500_000;

/** Why an endpoint ended a reply that is not finished. */
const CUT_SHORT = new Set(["length", "content-filter"]);

const TOO_LONG =
  /context.{0,20}(?:length|window|size)|(?:prompt|input|request).{0,20}too long|reduce the length|(?:maximum|exceeds?).{0,40}tokens/iu;

interface Request<Picked> {
  ask: Pick<ModelInUse, "model" | "silence"> & { picked: Picked };
  instructions: string;
  messages: Array<ModelMessage>;
  tools?: ToolSet;
  /** Whether an answer may have no text. */
  mayBeEmpty?: boolean;
  signal: AbortSignal;
  /** Gets the reply so far, one call at a time and none after the step ends. False cancels the request. */
  isWanted: (draft: Reply) => Promise<boolean>;
}

export type Spent<Picked = ThreadModel> = Picked & Pick<Step, "tokens" | "cost" | "milliseconds">;

/** `spent` is there when the endpoint reported it, which it can also do for a failed reply. */
type Outcome<Picked = never> =
  | {
      kind: "done";
      text: string;
      isAnswer: boolean;
      messages: Step["messages"];
      spent: Spent<Picked>;
    }
  /** `isCutOff` says that the endpoint had begun a reply, which may cost something. */
  | { kind: "failed"; isCutOff: boolean; spent?: Spent<Picked> }
  | { kind: "too_long" }
  /** Can work later. `after` is how many milliseconds the endpoint asks to wait. */
  | { kind: "retry"; after: number; spent?: Spent<Picked> }
  | { kind: "cancelled" };

function askedToWait(headers: Record<string, string> = {}): number {
  const after = headers["retry-after"] ?? "";
  const wait =
    Number.parseFloat(headers["retry-after-ms"] ?? "") ||
    Number.parseFloat(after) * 1000 ||
    Date.parse(after) - Date.now();
  return Math.max(wait || 0, 0);
}

/** An error inside a reply that has already begun. */
const streamedError = z.object({
  message: z.string(),
  code: z.coerce.number().int().optional().catch(undefined),
});

function failureOf(error: unknown): Outcome {
  const isRequest = APICallError.isInstance(error);
  if (isPermanentGuardedFetchError(isRequest ? error.cause : error)) {
    return { kind: "failed", isCutOff: false };
  }
  const { message, code = 500 } = isRequest
    ? { message: error.message + " " + (error.responseBody ?? ""), code: error.statusCode }
    : (streamedError.safeParse(error).data ?? { message: "" });
  if ([400, 413, 422, 500].includes(code) && TOO_LONG.test(message)) {
    return { kind: "too_long" };
  }
  const mayPass = isRequest
    ? error.isRetryable
    : code >= 500 || code === 408 || code === 429 || code < 400;
  return mayPass
    ? { kind: "retry", after: askedToWait(isRequest ? error.responseHeaders : {}) }
    : { kind: "failed", isCutOff: !isRequest };
}

/** What a reply has so far. */
interface Heard {
  at: number;
  text: string;
  /** Characters of it, thinking and calls included. */
  size: number;
  lookups: Map<string, Lookup | null>;
}

/** Reads the reply to its end. Gives why it failed, or null when the endpoint finished it. */
async function hear(
  parts: AsyncIterable<TextStreamPart<ToolSet>>,
  heard: Heard,
  failed: (error?: unknown) => Outcome,
): Promise<Outcome | null> {
  let toolFailure: { error: unknown } | null = null;
  try {
    for await (const part of parts) {
      heard.at = Date.now();
      if (part.type === "text-delta" || part.type === "reasoning-delta") {
        heard.size += part.text.length;
      } else if (part.type === "tool-input-delta") {
        heard.size += part.delta.length;
      }
      if (heard.size > REPLY_LIMIT) {
        return { kind: "failed", isCutOff: true };
      }
      if (part.type === "text-delta") {
        heard.text += part.text;
      } else if (part.type === "tool-call") {
        heard.lookups.set(part.toolCallId, lookupOf(part));
      } else if (part.type === "tool-result") {
        heard.lookups.set(part.toolCallId, lookupOf(part, part.output));
      } else if (part.type === "tool-error" && !part.dynamic) {
        // The SDK marks calls the model got wrong as dynamic and tells the model about them.
        toolFailure = { error: part.error };
        break;
      } else if (part.type === "error") {
        return failed(part.error);
      } else if (part.type === "abort") {
        return failed();
      }
    }
  } catch (error) {
    // The SDK throws, instead of sending an error part, when the connection drops during an answer.
    return failed(error);
  }
  if (toolFailure) {
    throw toolFailure.error;
  }
  return null;
}

export async function requestModel<Picked extends ThreadModel>({
  ask,
  instructions,
  messages,
  tools,
  mayBeEmpty = false,
  signal,
  isWanted,
}: Request<Picked>): Promise<Outcome<Picked>> {
  const unwanted = new AbortController();
  const cancelled = AbortSignal.any([signal, unwanted.signal]);
  const end = new AbortController();
  const startedAt = Date.now();
  const heard: Heard = { at: startedAt, text: "", size: 0, lookups: new Map() };

  async function read(): Promise<Outcome<Picked>> {
    const reply = streamText({
      model: ask.model,
      instructions,
      messages,
      ...(tools && { tools }),
      stopWhen: isStepCount(1),
      maxRetries: 0,
      abortSignal: AbortSignal.any([cancelled, end.signal]),
      // By default the SDK prints errors, which hold the request.
      onError: () => undefined,
    });
    const failure = await hear(reply.stream, heard, (error) => {
      // The SDK reports an abort in several ways. One that nobody asked for means silence.
      if (cancelled.aborted) {
        return { kind: "cancelled" };
      }
      return end.signal.aborted ? { kind: "retry", after: 0 } : failureOf(error);
    });
    if (failure) {
      return failure;
    }
    const { text } = heard;
    const { usage, toolCalls, finishReason, rawFinishReason } = await reply.finalStep;
    const spent = {
      ...ask.picked,
      tokens: { input: usage.inputTokens ?? null, output: usage.outputTokens ?? null },
      cost: reportedCost(usage.raw),
      milliseconds: Date.now() - startedAt,
    };
    if (rawFinishReason === "error") {
      return { kind: "retry", after: 0, spent };
    }
    const isAnswer = toolCalls.length === 0;
    if (
      CUT_SHORT.has(finishReason) ||
      CUT_SHORT.has(rawFinishReason ?? "") ||
      ((isAnswer || !tools) && !text.trim() && !mayBeEmpty)
    ) {
      return { kind: "failed", isCutOff: true, spent };
    }
    return {
      kind: "done",
      text,
      isAnswer,
      messages: await reply.responseMessages,
      spent,
    };
  }

  async function report() {
    const lookups = [...heard.lookups.values()].filter((it) => it !== null);
    if (!(await isWanted({ text: heard.text, lookups }))) {
      unwanted.abort();
    }
  }

  async function watch() {
    for (;;) {
      await sleep(TICK_MS, undefined, { signal: end.signal }).catch(() => undefined);
      if (end.signal.aborted) {
        return;
      }
      // The SDK's own limits start only once an endpoint has begun to answer.
      if (Date.now() - heard.at > ask.silence) {
        end.abort();
      }
      await report();
    }
  }

  try {
    const [outcome] = await Promise.all([
      read().finally(() => {
        end.abort();
      }),
      watch(),
    ]);
    if (outcome.kind !== "done" && outcome.kind !== "cancelled") {
      await report();
    }
    return outcome;
  } finally {
    end.abort();
  }
}

/** Waits before another request. Returns false as soon as nobody wants it any more. */
export async function waitWhileWanted(
  milliseconds: number,
  signal: AbortSignal,
  isWanted: () => Promise<boolean>,
): Promise<boolean> {
  const until = Date.now() + milliseconds;
  for (let left = milliseconds; left > 0 && !signal.aborted; left = until - Date.now()) {
    await sleep(Math.min(TICK_MS, left), undefined, { signal }).catch(() => undefined);
    if (!(await isWanted())) {
      return false;
    }
  }
  return true;
}
