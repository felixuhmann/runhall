import { readFile } from "node:fs/promises";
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
import type { TestedModel } from "../repositories/model-records.ts";

/** Together these stay below the minute after which many proxies give up on an answer. */
const TEST_TIMEOUT = 50_000;
const LIST_TIMEOUT = 5000;

export type ModelFetch = ReturnType<typeof createModelFetch>;

export interface ModelEndpoint {
  address: string;
  key: string | null;
}

export function createModelFetch(trustedOrigins: Array<string>) {
  const guarded = createGuardedFetch({ trustedOrigins });
  const send = async (input: string | URL | Request, init?: RequestInit) => {
    const { protocol, origin } = new URL(
      typeof input === "object" && "url" in input ? input.url : input,
    );
    if (protocol !== "https:" && !trustedOrigins.includes(origin)) {
      throw new GuardedFetchError(GuardedFetchErrorCode.PROTOCOL_NOT_ALLOWED, "Use HTTPS");
    }
    return guarded(input, { ...init, redirect: "error" });
  };
  return Object.assign(send, { close: () => guarded.close() });
}

export const languageModel = (
  modelFetch: ModelFetch,
  { address, key }: ModelEndpoint,
  model: string,
) =>
  createOpenAICompatible({
    name: "endpoint",
    baseURL: address,
    fetch: modelFetch,
    includeUsage: true,
    ...(key === null ? null : { apiKey: key }),
  })(model);

function explainFailure(error: unknown): Omit<ModelFailure, "model"> {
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

/** Some endpoints accept pictures but silently drop them. The code only appears in the pixels. */
async function readsPictures(
  modelFetch: ModelFetch,
  endpoint: ModelEndpoint,
  model: string,
  signal: AbortSignal,
) {
  const image = await readFile(new URL("./read-code.png", import.meta.url));
  const reply = streamText({
    model: languageModel(modelFetch, endpoint, model),
    messages: [
      {
        role: "user",
        content: [
          { type: "text", text: "Read the code in this picture. Reply with just the code." },
          { type: "file", data: image, mediaType: "image/png" },
        ],
      },
    ],
    abortSignal: signal,
    maxRetries: 0,
    maxOutputTokens: 100,
    onError: () => undefined,
  });
  const result = await reply.text;
  return result.replaceAll(/\s/gu, "").toUpperCase() === "RIVER27";
}

async function testModel(
  modelFetch: ModelFetch,
  endpoint: ModelEndpoint,
  model: string,
): Promise<{ failure: ModelFailure } | { reportsCost: boolean; readsPictures: boolean }> {
  const fail = (failure: Omit<ModelFailure, "model">) => ({ failure: { model, ...failure } });
  const signal = AbortSignal.timeout(TEST_TIMEOUT);
  const codeWord = randomUUID().slice(0, 8);
  let isToolUsed = false;
  let text = "";
  const reply = streamText({
    model: languageModel(modelFetch, endpoint, model),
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
    abortSignal: signal,
    // By default the SDK prints errors, which hold the request.
    onError: () => undefined,
  });
  try {
    for await (const part of reply.stream) {
      if (part.type === "abort") {
        return fail({ reason: "timed_out" });
      }
      if (part.type === "error") {
        return fail(explainFailure(part.error));
      }
      if (part.type === "text-delta") {
        text += part.text;
      }
    }
  } catch {
    // The SDK throws, instead of sending an error part, when the connection drops during an answer.
    return fail({ reason: "endpoint_error" });
  }
  if (!isToolUsed) {
    return fail({ reason: "no_tools" });
  }
  if (!text.toLowerCase().includes(codeWord)) {
    return fail({ reason: "no_answer" });
  }
  const { usage: used } = await reply.finalStep;
  return {
    reportsCost: reportedCost(used.raw) !== null,
    readsPictures: await readsPictures(modelFetch, endpoint, model, signal).catch(() => false),
  };
}

const usage = z.object({
  cost: z.number(),
  is_byok: z.boolean().nullish(),
  cost_details: z.object({ upstream_inference_cost: z.number().nullish() }).nullish(),
});

/** What an endpoint says it charged, in US dollars. Null when it does not say, or only in part. */
export function reportedCost(raw: unknown): number | null {
  const { data } = usage.safeParse(raw);
  if (!data) {
    return null;
  }
  // With the workspace's own provider key, `cost` leaves out what the provider charges.
  const upstream = data.is_byok ? data.cost_details?.upstream_inference_cost : 0;
  return typeof upstream === "number" ? data.cost + upstream : null;
}

const tokens = z.int().positive().max(100_000_000).optional().catch(undefined);
const kinds = z.array(z.string()).optional().catch(undefined);
/** OpenRouter says `context_length` and vLLM says `max_model_len`. The rest is from OpenRouter. */
const modelList = z.object({
  data: z.array(
    z.object({
      id: z.string(),
      name: z.string().optional().catch(undefined),
      context_length: tokens,
      max_model_len: tokens,
      supported_parameters: kinds,
      architecture: z.object({ output_modalities: kinds }).optional().catch(undefined),
    }),
  ),
});

export interface ListedModel {
  name: string;
  title: string | null;
  contextWindow: number | null;
  /** False when the endpoint says that the model cannot use tools or write text. */
  isSuitable: boolean;
}

/** Asks an endpoint what it offers. One without a list gives an empty one. */
export async function readEndpoint(
  modelFetch: ModelFetch,
  { address, key }: ModelEndpoint,
): Promise<{ failure: ModelFailure } | { models: Array<ListedModel> }> {
  const signal = AbortSignal.timeout(LIST_TIMEOUT);
  try {
    const response = await modelFetch(address + "/models", {
      headers: key === null ? {} : { authorization: "Bearer " + key },
      signal,
    });
    // Not 403, because a key may be allowed to use models and not to list them.
    if (response.status === 401) {
      return { failure: { reason: "key_refused", status: 401 } };
    }
    const list = modelList.safeParse(await readBodyAsJson(response).catch(() => null));
    return {
      models: (list.data?.data ?? []).map((model) => ({
        name: model.id,
        title: model.name ?? null,
        contextWindow: model.context_length ?? model.max_model_len ?? null,
        isSuitable:
          (model.supported_parameters?.includes("tools") ?? true) &&
          (model.architecture?.output_modalities?.includes("text") ?? true),
      })),
    };
  } catch (error) {
    // Fetch wraps what stops it while it connects, such as a name that leads to a private address.
    const refusal = error instanceof TypeError ? error.cause : error;
    if (isGuardedFetchError(refusal)) {
      return { failure: { reason: "address_refused" } };
    }
    return signal.aborted ? { models: [] } : { failure: { reason: "unreachable" } };
  }
}

/** Asks the endpoint, then tests these models on it. Gives the first failure. */
export async function testEndpoint(
  modelFetch: ModelFetch,
  endpoint: ModelEndpoint,
  names: Array<string>,
): Promise<{ failure: ModelFailure } | { models: Array<TestedModel> }> {
  const listed = await readEndpoint(modelFetch, endpoint);
  if ("failure" in listed) {
    return listed;
  }
  const windows = new Map(listed.models.map((model) => [model.name, model.contextWindow]));
  const models: Array<TestedModel> = [];
  for (const result of await Promise.all(
    names.map(async (name) => ({ name, ...(await testModel(modelFetch, endpoint, name)) })),
  )) {
    if ("failure" in result) {
      return { failure: result.failure };
    }
    models.push({ ...result, contextWindow: windows.get(result.name) ?? null });
  }
  return { models };
}
