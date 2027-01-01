import { setTimeout as sleep } from "node:timers/promises";
import type {
  LanguageModelV4,
  LanguageModelV4CallOptions,
  LanguageModelV4StreamPart,
} from "@ai-sdk/provider";
import { MAC, modelKey } from "@company/shared";
import type { TurnPart } from "@company/shared";
import { enterAs } from "../../database/gate.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import type { DeviceInUse } from "../models/open-model.service.ts";
import { REPLY_LIMIT } from "../models/request.client.ts";
import { begin, letGo } from "./turn-begin.service.ts";
import { close, nextWord, pickUp } from "./turn-parts.service.ts";
import { decide, passOn, tell } from "./turn-results.service.ts";
import {
  addCost,
  longer,
  newState,
  nextNews,
  readRefusal,
  SOONEST_MS,
} from "./turn-state.service.ts";
import type { Turn, TurnState, TurnWork } from "./turn-state.service.ts";
import {
  ASIDE,
  failures,
  finishOf,
  onlyAnswers,
  repeatsCall,
  withoutSystem,
} from "./turns.rules.ts";
import type { Failure, Session, StepPart } from "./turns.rules.ts";

/** The turn under way with the results of its last step, or a new one. */
async function turnFor(
  state: TurnState,
  on: DeviceInUse,
  options: LanguageModelV4CallOptions,
  wanted: Session,
) {
  const { turn } = state;
  const prompt = withoutSystem(options.prompt);
  const isSame = turn !== null && modelKey(turn.on.picked) === modelKey(on.picked);
  const answers = turn && isSame && !turn.isClosing ? onlyAnswers(turn, prompt) : null;
  if (turn && answers) {
    turn.prompt = prompt;
    turn.read = wanted.read;
    await tell(state, turn, answers, wanted.pictures);
  } else if (!turn || !isSame || turn.isOver) {
    state.turn = null;
  } else if (!(await close(state, turn, options.abortSignal)) && wanted !== ASIDE) {
    // The next request reads the thread again.
    return "retry";
  }
  if (state.turn) {
    return state.turn;
  }
  options.abortSignal?.throwIfAborted();
  const begun = await begin(state, on, options, wanted);
  state.turn = typeof begun === "string" ? null : begun;
  return begun;
}

/** What is no step, and whether the turn failed with it. */
function note(state: TurnState, part: Exclude<TurnPart, StepPart>): Failure | null {
  if (part.kind === "refused") {
    state.isRefused = true;
    return part.isOver ? "failed" : null;
  }
  if (part.kind === "begun") {
    state.hasStarted = true;
  }
  return part.kind === "failed" ? part.reason : null;
}

/** The step as the answer of a model. Whoever stops reading has not taken what comes after. */
async function* take(
  state: TurnState,
  open: Turn,
  part: StepPart,
): AsyncGenerator<LanguageModelV4StreamPart> {
  if (part.text.trim()) {
    yield { type: "text-start", id: "0" };
    yield { type: "text-delta", id: "0", delta: part.text };
    yield { type: "text-end", id: "0" };
  }
  open.heard += 1;
  open.isOver = part.isLast;
  state.hasStarted = !part.isLast;
  state.session = part.session;
  state.read = open.read;
  open.last = new Set(part.calls.map(({ callId }) => callId));
  open.waiting = new Set(part.calls.flatMap((it) => (it.tool === MAC ? [] : [it.callId])));
  for (const { callId, tool, input } of part.calls) {
    open.calls.add(callId);
    yield { type: "tool-call", toolCallId: callId, toolName: tool, input };
  }
  yield finishOf(part);
}

/** What a step means for a request. One that only costs something is not its answer. */
function meaningOf(
  open: Turn,
  part: StepPart,
  { size, isWhole }: { size: number; isWhole: boolean },
): "cost" | "answer" | "too_much" {
  if (repeatsCall(open.calls, part) || size > REPLY_LIMIT) {
    return "too_much";
  }
  const isAnswer = part.isLast || part.calls.length > 0 || (!isWhole && part.text.trim() !== "");
  return isAnswer ? "answer" : "cost";
}

/** How a request waits for what the device says. It waits longer while nothing comes. */
interface Waiting {
  isWhole: boolean;
  signal: AbortSignal | undefined;
  wait: number;
}

/** The next part of the turn, or why none comes any more. Shows the draft of the answer until then. */
async function nextPart(
  state: TurnState,
  on: DeviceInUse,
  open: Turn,
  waiting: Waiting,
): Promise<TurnPart | Failure> {
  for (;;) {
    const news = await nextNews(state, open);
    if (news?.part) {
      return news.part;
    }
    if (news?.isAway) {
      if ((await letGo(state, on.picked.deviceId)) === "back") {
        continue;
      }
      return "retry";
    }
    if (!news || news.isLost) {
      return "retry";
    }
    if (!waiting.isWhole && news.text.trim() && news.text !== state.draft) {
      state.draft = news.text;
      waiting.wait = SOONEST_MS;
    }
    await sleep(waiting.wait, undefined, waiting.signal ? { signal: waiting.signal } : {});
    waiting.wait = longer(waiting.wait);
  }
}

async function* answer(
  state: TurnState,
  on: DeviceInUse,
  options: LanguageModelV4CallOptions,
  wanted: Session,
): AsyncGenerator<LanguageModelV4StreamPart> {
  // Before the last turn ends, which can take a while. Its words are saved by now.
  state.draft = "";
  yield { type: "stream-start", warnings: [] };
  const open = await turnFor(state, on, options, wanted);
  // Without tools, as for a summary, only the step that ends the turn counts.
  const isWhole = !options.tools?.length;
  let failure = typeof open === "string" ? open : null;
  let size = 0;
  const waiting = { isWhole, signal: options.abortSignal, wait: SOONEST_MS };
  while (typeof open !== "string" && !failure) {
    const part = await nextPart(state, on, open, waiting);
    if (typeof part === "string") {
      failure = part;
      continue;
    }
    if (part.kind !== "step") {
      open.heard += 1;
      failure = note(state, part);
      continue;
    }
    size += part.text.length + part.calls.reduce((sum, { input }) => sum + input.length, 0);
    const meaning = meaningOf(open, part, { size, isWhole });
    if (meaning === "answer") {
      yield* take(state, open, part);
      return;
    }
    if (meaning === "too_much") {
      failure = "failed";
      continue;
    }
    addCost(state, on, part);
    open.heard += 1;
  }
  // Its rows stay until the next turn or the end of the run, because they say why it failed.
  state.turn = null;
  yield { type: "error", error: failures[failure ?? "retry"] };
}

/** The device as one more model for `requestModel`. Each request is one step. */
const modelOn = (state: TurnState, on: DeviceInUse, wanted: () => Session) => ({
  ...on,
  model: {
    specificationVersion: "v4",
    provider: "runhall.device",
    modelId: on.picked.model,
    supportedUrls: {},
    doGenerate: () => {
      throw new Error("A device only streams");
    },
    doStream: async (options) => {
      const parts = answer(state, on, options, wanted());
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
  } satisfies LanguageModelV4,
  readsPictures: true,
  silence: Infinity,
});

/**
 * Nothing is left to read. In the transaction that pauses the run, or once this worker is done with
 * it. Another one that took it since still has to read what the turn had said.
 */
async function end(state: TurnState, records?: WorkspaceRecords) {
  const { database, workspaceId, reader, personId, run, claim } = state;
  state.turn = null;
  if (personId === null) {
    return;
  }
  const remove = (inside: WorkspaceRecords) =>
    inside.actingAs(personId, () => inside.turns.end(claim));
  await (records
    ? remove(records)
    : enterAs(database, workspaceId, reader, async (entry) => {
        const latest = await entry.records.runs.hold(claim.conversationId);
        if (latest?.id !== run?.runId || latest?.claim === run?.claim) {
          await remove(entry.records);
        }
      }));
}

/**
 * Has a device of the thread's person take the place of a provider for one claim of a run. A turn is
 * one session of the harness there and can take many steps, so it stays open between the requests of
 * the worker. A look back has the negative number of its attempt as the claim, and a draft its
 * recording. Both hold no run, so they never wait for the device.
 */
export function deviceTurns(work: TurnWork) {
  const state = newState(work);
  return {
    ask: (on: DeviceInUse, wanted: () => Session) => modelOn(state, on, wanted),

    /** What the turn under way runs on. Null once its last step came. */
    openOn: () => (state.turn && !state.turn.isOver ? state.turn.on : null),

    passOn: () => passOn(state),
    pickUp: () => pickUp(state),
    isRefused: () => state.isRefused,
    readRefusal: (records: WorkspaceRecords) => readRefusal(state, records),
    letGo: (deviceId: string, finish?: (records: WorkspaceRecords) => Promise<void>) =>
      letGo(state, deviceId, finish),
    isWaiting: () => state.isWaiting,
    session: () => state.session,
    draft: () => state.draft,
    read: () => state.read,

    /**
     * Before a request that takes no step with calls, such as a summary. Returns whether the turn under
     * way still has one, which then has to come first.
     */
    isBehind: async (signal: AbortSignal) =>
      state.turn !== null && !state.turn.isOver && (await close(state, state.turn, signal)),

    /** Whether a turn has closed since the last look. The thread has to be read again then. */
    takeClosed: () => {
      const taken = state.hasClosed;
      state.hasClosed = false;
      return taken;
    },

    /** What answers cost that no step says, once. */
    takeCost: () => {
      const taken = state.cost;
      state.cost = null;
      return taken;
    },

    nextWord: (signal: AbortSignal) => nextWord(state, signal),
    decide: (
      records: WorkspaceRecords,
      callId: string,
      verdict: { isAllowed: boolean; message: string },
    ) => decide(state, records, callId, verdict),
    end: (records?: WorkspaceRecords) => end(state, records),
  };
}
