import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { isDeepStrictEqual } from "node:util";
import type {
  LanguageModelV4,
  LanguageModelV4CallOptions,
  LanguageModelV4Prompt,
  LanguageModelV4StreamPart,
} from "@ai-sdk/provider";
import { DEVICE_MESSAGE_LIMIT, modelKey, turnBegin } from "@company/shared";
import type { TurnPart } from "@company/shared";
import { answersIn } from "../domain/run.ts";
import type { Reader } from "../repositories/database.ts";
import type { Claim } from "../repositories/run-records.ts";
import type { WorkspaceRecords } from "../repositories/workspace-records.ts";
import { enterAs } from "./gate.ts";
import { REPLY_LIMIT } from "./model-request.ts";
import type { DeviceInUse } from "./models.ts";
import type { Runtime } from "./runtime.ts";

/** How often a worker looks for the next part. It waits longer while nothing comes. */
const SOONEST_MS = 100;
const LATEST_MS = 1000;

/** The rest of the message that brings a turn to the device. */
const ENVELOPE = 1000;

interface Turn {
  id: string;
  on: DeviceInUse;
  /** What its last request asked, without the instructions. */
  prompt: LanguageModelV4Prompt;
  /** How many parts came and how many results went down. */
  heard: number;
  told: number;
  /** Every call so far, those of the last step, and those of them whose result has not gone down. */
  calls: Set<string>;
  last: Set<string>;
  waiting: Set<string>;
  isOver: boolean;
}

type Answers = Iterable<readonly [callId: string, output: unknown]>;

const withoutSystem = (prompt: LanguageModelV4Prompt) =>
  prompt.filter(({ role }) => role !== "system");

/**
 * The results that a request adds to the turn. Null when it brings anything else, such as a message
 * or a summary, or when something before the last step has changed.
 */
function onlyAnswers(turn: Turn, prompt: LanguageModelV4Prompt): Map<string, unknown> | null {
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

/** In the shape that `requestModel` knows from an endpoint that fails while it answers. */
const failures = {
  retry: { code: 503, message: "The device did not finish" },
  failed: { code: 400, message: "The device could not do this" },
  too_long: { code: 413, message: "The request is too long" },
};

/**
 * Has a device of the thread's person take the place of a provider for one claim of a run. A turn is
 * one session of the harness there and can take many steps, so it stays open between the requests of
 * the worker.
 */
export function deviceTurns({
  runtime: { database },
  workspaceId,
  reader,
  claim,
}: {
  runtime: Runtime;
  workspaceId: string;
  reader: Reader;
  claim: Claim;
}) {
  const personId = "userId" in reader ? reader.userId : reader.privateTo;
  let turn: Turn | null = null;

  const asPerson = <T>(work: (turns: WorkspaceRecords["turns"]) => Promise<T>) => {
    if (personId === null) {
      throw new Error("A shared thread has no device");
    }
    return database.inWorkspace({ workspaceId, userId: personId }, ({ turns }) => work(turns));
  };

  /** Does nothing and returns null once the run was stopped or another worker has it. */
  const whileHeld = <T>(work: (turns: WorkspaceRecords["turns"]) => Promise<T>) =>
    enterAs(database, workspaceId, reader, async ({ records }) =>
      personId !== null && (await records.runs.keep(claim))
        ? records.actingAs(personId, () => work(records.turns))
        : null,
    );

  async function end() {
    const id = turn?.id;
    turn = null;
    if (id) {
      await asPerson((turns) => turns.end(id));
    }
  }

  /** Sends each result once. Without its turn, the next request begins one that has them all. */
  async function tell(open: Turn, answers: Answers) {
    const results = [...answers].filter(([callId]) => open.waiting.has(callId));
    if (results.length === 0) {
      return;
    }
    const parts = results.map(([callId, output], index) => ({
      number: open.told + index + 1,
      result: { callId, output },
    }));
    if (await whileHeld((turns) => turns.answer(open.id, parts))) {
      open.told += parts.length;
      for (const [callId] of results) {
        open.waiting.delete(callId);
      }
    } else {
      await end();
    }
  }

  async function begin(
    on: DeviceInUse,
    { prompt, tools = [] }: LanguageModelV4CallOptions,
  ): Promise<Turn | keyof typeof failures> {
    const { deviceId, harness, model } = on.picked;
    const sent = JSON.stringify({
      conversationId: claim.conversationId,
      harness,
      model,
      instructions: prompt
        .flatMap((message) => (message.role === "system" ? [message.content] : []))
        .join("\n"),
      prompt: withoutSystem(prompt),
      tools: tools.flatMap((tool) =>
        tool.type === "function"
          ? [
              {
                name: tool.name,
                description: tool.description ?? "",
                inputSchema: tool.inputSchema,
              },
            ]
          : [],
      ),
    });
    if (Buffer.byteLength(sent) > DEVICE_MESSAGE_LIMIT - ENVELOPE) {
      return "too_long";
    }
    const next = turnBegin.parse(JSON.parse(sent));
    const id = randomUUID();
    const isBegun = await whileHeld(async (turns) => {
      await turns.begin(claim, { id, deviceId, begin: next });
      return true;
    });
    return isBegun
      ? {
          id,
          on,
          prompt: withoutSystem(prompt),
          heard: 0,
          told: 0,
          calls: new Set(),
          last: new Set(),
          waiting: new Set(),
          isOver: false,
        }
      : "retry";
  }

  /** The turn under way with the results of its last step, or a new one. */
  async function turnFor(on: DeviceInUse, options: LanguageModelV4CallOptions) {
    const prompt = withoutSystem(options.prompt);
    const isSame = turn !== null && modelKey(turn.on.picked) === modelKey(on.picked);
    const answers = turn && isSame ? onlyAnswers(turn, prompt) : null;
    if (turn && answers) {
      turn.prompt = prompt;
      await tell(turn, answers);
    } else {
      await end();
    }
    if (turn) {
      return turn;
    }
    const begun = await begin(on, options);
    turn = typeof begun === "string" ? null : begun;
    return begun;
  }

  async function* answer(
    on: DeviceInUse,
    options: LanguageModelV4CallOptions,
  ): AsyncGenerator<LanguageModelV4StreamPart> {
    yield { type: "stream-start", warnings: [] };
    const open = await turnFor(on, options);
    // Without tools, as for a summary, only the step that ends the turn counts.
    const isWhole = !options.tools?.length;
    let failure: keyof typeof failures | null = typeof open === "string" ? open : null;
    let text = "";
    let size = 0;
    let wait = SOONEST_MS;
    while (typeof open !== "string" && !failure) {
      const news = await asPerson((turns) => turns.news(open.id, open.heard + 1));
      const { part } = news ?? {};
      const written = part?.kind === "step" ? part.text : (news?.text ?? "");
      if (part && part.kind !== "step") {
        open.heard += 1;
        failure = part.kind === "failed" ? part.reason : null;
        continue;
      }
      if (part ? !written.startsWith(text) || repeatsCall(open, part) : !news || news.isLost) {
        failure = part ? "failed" : "retry";
        continue;
      }
      if (part) {
        size += written.length + part.calls.reduce((sum, { input }) => sum + input.length, 0);
        if (size > REPLY_LIMIT) {
          failure = "failed";
          continue;
        }
        if (!part.isLast && !part.calls.length && (isWhole || !written.trim())) {
          open.heard += 1;
          continue;
        }
      }
      if (
        (part || !isWhole) &&
        written.trim() &&
        written.length > text.length &&
        written.startsWith(text)
      ) {
        if (!text) {
          yield { type: "text-start", id: "0" };
        }
        yield { type: "text-delta", id: "0", delta: written.slice(text.length) };
        text = written;
        wait = SOONEST_MS;
      }
      if (part) {
        if (text) {
          yield { type: "text-end", id: "0" };
        }
        open.heard += 1;
        open.isOver = part.isLast;
        open.last = new Set(part.calls.map(({ callId }) => callId));
        open.waiting = new Set(open.last);
        for (const { callId, tool, input } of part.calls) {
          open.calls.add(callId);
          yield { type: "tool-call", toolCallId: callId, toolName: tool, input };
        }
        yield {
          type: "finish",
          finishReason: { unified: part.calls.length ? "tool-calls" : "stop", raw: undefined },
          usage: {
            inputTokens: {
              total: part.tokens.input ?? undefined,
              noCache: undefined,
              cacheRead: undefined,
              cacheWrite: undefined,
            },
            outputTokens: {
              total: part.tokens.output ?? undefined,
              text: undefined,
              reasoning: undefined,
            },
          },
        };
        return;
      }
      await sleep(wait, undefined, options.abortSignal ? { signal: options.abortSignal } : {});
      wait = Math.min(wait * 2, LATEST_MS);
    }
    await end();
    yield { type: "error", error: failures[failure ?? "retry"] };
  }

  return {
    /** The device as one more model for `requestModel`. Each request is one step. */
    model: (on: DeviceInUse): LanguageModelV4 => ({
      specificationVersion: "v4",
      provider: "runhall.device",
      modelId: on.picked.model,
      supportedUrls: {},
      doGenerate: () => {
        throw new Error("A device only streams");
      },
      doStream: async (options) => {
        const parts = answer(on, options);
        return {
          stream: new ReadableStream<LanguageModelV4StreamPart>({
            pull: async (controller) => {
              const next = await parts.next();
              if (next.done) {
                controller.close();
              } else {
                controller.enqueue(next.value);
              }
            },
          }),
        };
      },
    }),

    /** What the turn under way runs on. Null once its last step came. */
    openOn: () => (turn && !turn.isOver ? turn.on : null),

    /** Lets the harness go on with every call that has a saved result, before the others have one. */
    passOn: async () => {
      const open = turn;
      if (!open?.waiting.size || open.isOver) {
        return;
      }
      const last = await enterAs(database, workspaceId, reader, ({ records }) =>
        records.runs.lastStep(claim.runId),
      );
      if (last) {
        await tell(open, answersIn(last.step.messages, last.results));
      }
    },

    end,
  };
}

/** Results are told apart by their call, so a harness that uses an ID again would mix them up. */
const repeatsCall = ({ calls }: Turn, part: Extract<TurnPart, { kind: "step" }>) =>
  part.calls.some(({ callId }) => calls.has(callId)) ||
  new Set(part.calls.map(({ callId }) => callId)).size < part.calls.length;
