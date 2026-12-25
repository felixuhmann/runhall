import { randomUUID } from "node:crypto";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import type { ModelFailure } from "@company/shared";
import { APICallError, isStepCount, streamText, tool } from "ai";
import {
  createGuardedFetch,
  GuardedFetchError,
  GuardedFetchErrorCode,
  isGuardedFetchError,
  readBodyAsJson,
} from "guarded-fetch";
import { z } from "zod";

// A warning can quote the request.
globalThis.AI_SDK_LOG_WARNINGS = false;

/** Together these stay below the minute after which many proxies give up on an answer. */
const TEST_TIMEOUT = 50_000;
const LIST_TIMEOUT = 5000;

export type ModelFetch = ReturnType<typeof createModelFetch>;

/** What a request to a model needs. The key is in plain text, so this never leaves the services. */
export interface ModelEndpoint {
  address: string;
  key: string | null;
}

/**
 * Reaches public HTTPS addresses, and any address on the trusted origins. It checks the address it
 * actually connects to and follows no redirects.
 */
export function createModelFetch(trustedOrigins: Array<string>) {
  const guarded = createGuardedFetch({ trustedOrigins });
  const send = async (input: string | URL | Request, init?: RequestInit) => {
    const { protocol, origin } = new URL(
      typeof input === "object" && "url" in input ? input.url : input,
    );
    if (protocol !== "https:" && !trustedOrigins.includes(origin)) {
      throw new GuardedFetchError(GuardedFetchErrorCode.PROTOCOL_NOT_ALLOWED, "Use HTTPS");
    }
    return guarded(input, init);
  };
  return Object.assign(send, { close: () => guarded.close() });
}

/** Never passes on what the endpoint said, because that can repeat the key. */
function explainFailure(error: unknown): Omit<ModelFailure, "model"> {
  const cause = APICallError.isInstance(error) ? error.cause : error;
  if (isGuardedFetchError(cause)) {
    return { reason: "address_refused" };
  }
  if (!APICallError.isInstance(error)) {
    return { reason: "endpoint_error" };
  }
  const { statusCode: status } = error;
  switch (status) {
    case undefined:
      return { reason: "unreachable" };
    case 401:
    case 403:
      return { reason: "key_refused", status };
    case 404:
      return { reason: "unknown_model", status };
    default:
      return { reason: "endpoint_error", status };
  }
}

/** Whether a model can do what Ask needs: stream, call a tool and use its result. Null means yes. */
export async function testModel(
  modelFetch: ModelFetch,
  { address, key }: ModelEndpoint,
  model: string,
): Promise<ModelFailure | null> {
  const codeWord = randomUUID().slice(0, 8);
  const provider = createOpenAICompatible({
    name: "endpoint",
    baseURL: address,
    fetch: modelFetch,
    includeUsage: true,
    ...(key === null ? null : { apiKey: key }),
  });
  let isToolUsed = false;
  let text = "";
  const { stream } = streamText({
    model: provider(model),
    prompt: "Call the code_word tool. Then answer with the code word it returned.",
    tools: {
      code_word: tool({
        description: "Returns the code word.",
        inputSchema: z.object({}),
        execute: () => {
          isToolUsed = true;
          return codeWord;
        },
      }),
    },
    toolChoice: "auto",
    stopWhen: isStepCount(2),
    maxRetries: 0,
    abortSignal: AbortSignal.timeout(TEST_TIMEOUT),
    // By default the SDK prints errors, which hold the request.
    onError: () => undefined,
  });
  for await (const part of stream) {
    if (part.type === "abort") {
      return { model, reason: "timed_out" };
    }
    if (part.type === "error") {
      return { model, ...explainFailure(part.error) };
    }
    if (part.type === "text-delta") {
      text += part.text;
    }
  }
  if (!isToolUsed) {
    return { model, reason: "no_tools" };
  }
  return text.toLowerCase().includes(codeWord) ? null : { model, reason: "no_answer" };
}

const tokens = z.int().positive().max(100_000_000).optional().catch(undefined);
/** OpenRouter says `context_length` and vLLM says `max_model_len`. */
const modelList = z.object({
  data: z.array(z.object({ id: z.string(), context_length: tokens, max_model_len: tokens })),
});

/** The context windows the endpoint lists by model name. Most endpoints list none. */
export async function listContextWindows(
  modelFetch: ModelFetch,
  { address, key }: ModelEndpoint,
): Promise<Map<string, number | undefined>> {
  try {
    const response = await modelFetch(address + "/models", {
      headers: key === null ? {} : { authorization: "Bearer " + key },
      signal: AbortSignal.timeout(LIST_TIMEOUT),
    });
    const { data } = modelList.parse(await readBodyAsJson(response));
    return new Map(data.map((model) => [model.id, model.context_length ?? model.max_model_len]));
  } catch {
    return new Map();
  }
}
