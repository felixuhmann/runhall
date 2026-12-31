import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { APICallError } from "@ai-sdk/provider";
import type {
  LanguageModelV4FilePart,
  LanguageModelV4FunctionTool,
  LanguageModelV4Prompt,
  LanguageModelV4TextPart,
  LanguageModelV4ToolCall,
  LanguageModelV4ToolResultPart,
} from "@ai-sdk/provider";
import type { PlanLimits, ReadyHarness, TokenCounts, TurnPicture } from "@company/shared";
import { z } from "zod";
import { macCall, planFailure } from "@company/shared";
import { closed, failed, HarnessFailure } from "../src/harnesses/harness.ts";
import { whenAborted } from "../src/harnesses/ending.ts";
import { pictureParts } from "../src/harnesses/pictures.ts";
import type { Harness, HarnessTurn } from "../src/harnesses/harness.ts";
import { countingUsage } from "../src/harnesses/usage.ts";

/** Runhall made these with the same package, so they are taken as they are. */
const asked = z.custom<LanguageModelV4Prompt>();
const usable = z.custom<LanguageModelV4FunctionTool>();
const answered = z.custom<LanguageModelV4ToolResultPart["output"]>();

const shown = (pictures: Array<TurnPicture>): LanguageModelV4Prompt => {
  const content = pictureParts<LanguageModelV4TextPart | LanguageModelV4FilePart>(pictures, {
    text: (text) => ({ type: "text", text }),
    picture: (data) => ({
      type: "file",
      data: { type: "data", data },
      mediaType: "image/jpeg",
    }),
  });
  return content.length > 0 ? [{ role: "user", content }] : [];
};

function failureOf(error: unknown) {
  if (!APICallError.isInstance(error)) {
    return failed("retry", "The scripted model broke off");
  }
  const { isRetryable, message, responseBody = "" } = error;
  const isTooLong = /too long|maximum context/u.test(message + responseBody);
  return failed(isTooLong ? "too_long" : isRetryable ? "retry" : "failed", message);
}

const MINUTE = 60_000;
/** Always the same is left. */
const limitsAt = (now: number): PlanLimits => {
  const resetsIn = (minutes: number) => new Date(now + minutes * MINUTE).toISOString();
  return {
    readAt: resetsIn(0),
    windows: [
      { label: "Session", minutes: 300, used: 38, resetsAt: resetsIn(130) },
      { label: "Weekly", minutes: 10_080, used: 60, resetsAt: resetsIn(7200) },
    ],
  };
};

/** `Refuse: limit` in the last message says that the plan does not work now, until another message. */
function refusalIn(prompt: LanguageModelV4Prompt) {
  const said = JSON.stringify(prompt.findLast(({ role }) => role === "user") ?? null);
  const reason = planFailure.safeParse(/Refuse: (\w+)/u.exec(said)?.[1]);
  return reason.success
    ? new HarnessFailure(
        {
          kind: "refused",
          reason: reason.data,
          resetsAt: reason.data === "signed_out" ? null : "2030-12-29T13:00:00.000Z",
          isOver: true,
        },
        "The scripted plan does not work now",
      )
    : null;
}

/**
 * Stands in for a coding tool in tests. It works through a turn by itself as those do, and asks one
 * of the scripted models that the other tests give to the server. `inOrder` says which of the calls
 * of a step it runs first.
 */
export function scripted(
  { url, key, models }: { url: string; key: string; models: ReadyHarness["models"] },
  inOrder = (calls: Array<LanguageModelV4ToolCall>) => calls,
): Harness {
  const provider = createOpenAICompatible({ name: "scripted", baseURL: url, apiKey: key });

  async function answer(
    name: string,
    prompt: LanguageModelV4Prompt,
    tools: Array<LanguageModelV4FunctionTool>,
    { signal, draft, step }: HarnessTurn,
    onUsage: (counts: TokenCounts) => void,
  ) {
    const { stream } = await provider(name).doStream({ prompt, tools, abortSignal: signal });
    let text = "";
    const calls: Array<LanguageModelV4ToolCall> = [];
    let tokens: { input: number | null; output: number | null } = { input: null, output: null };
    for await (const part of stream) {
      if (part.type === "text-delta") {
        text += part.delta;
        draft(text);
      } else if (part.type === "tool-call") {
        calls.push(part);
      } else if (part.type === "finish") {
        const { inputTokens, outputTokens } = part.usage;
        tokens = { input: inputTokens.total ?? null, output: outputTokens.total ?? null };
        const { noCache = 0, cacheRead = 0, cacheWrite = 0 } = inputTokens;
        const output = outputTokens.total ?? 0;
        onUsage({ input: noCache, cacheRead, cacheWrite, cacheWriteHour: 0, output });
      } else if (part.type === "error") {
        throw part.error;
      }
    }
    step({
      text,
      calls: calls.map(({ toolCallId, toolName, input }) => ({
        callId: toolCallId,
        of: "runhall",
        tool: toolName,
        input: macCall.shape.input.parse(JSON.parse(input)),
      })),
      tokens,
      isLast: calls.length === 0,
      session: null,
    });
    return { text, calls };
  }

  return {
    name: "scripted",
    report: () =>
      Promise.resolve({
        state: "ready",
        harness: "scripted",
        pays: "plan",
        plan: null,
        limits: limitsAt(Date.now()),
        models,
      }),
    run: async (begin, io) => {
      const { model, instructions, prompt: given, pictures, tools: offered } = begin;
      const tools = offered.map((tool) => usable.parse({ type: "function", ...tool }));
      const prompt = asked.parse([{ role: "system", content: instructions }, ...given]);
      prompt.push(...shown(pictures));
      const refusal = refusalIn(prompt);
      if (refusal) {
        throw refusal;
      }
      const count = countingUsage(io.usage);
      const closing = whenAborted(io.closing).then(() => null);
      for (let asked = 1; ; asked += 1) {
        const { text, calls } = await answer(model, prompt, tools, io, (counts) => {
          count(String(asked), model, counts);
        }).catch((error: unknown) => {
          throw failureOf(error);
        });
        if (calls.length === 0) {
          return;
        }
        prompt.push({
          role: "assistant",
          content: [
            { type: "text", text },
            ...calls.map((call) => ({ ...call, input: JSON.parse(call.input) as unknown })),
          ],
        });
        const results: Array<LanguageModelV4ToolResultPart> = [];
        const seen: Array<TurnPicture> = [];
        // One after the other, as Claude Code does.
        for (const { toolCallId, toolName } of inOrder(calls)) {
          const result = await Promise.race([io.result(toolCallId), closing]);
          if (!result) {
            throw closed();
          }
          const { output, picture } = result;
          results.push({
            type: "tool-result",
            toolCallId,
            toolName,
            output: answered.parse(output),
          });
          seen.push(...(picture ? [picture] : []));
        }
        prompt.push({ role: "tool", content: results }, ...shown(seen));
      }
    },
  };
}
