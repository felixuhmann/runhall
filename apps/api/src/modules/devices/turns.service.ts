import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { isDeepStrictEqual } from "node:util";
import type {
  LanguageModelV4,
  LanguageModelV4CallOptions,
  LanguageModelV4Prompt,
  LanguageModelV4StreamPart,
} from "@ai-sdk/provider";
import { DEVICE_ENVELOPE, DEVICE_MESSAGE_LIMIT, MAC, modelKey } from "@company/shared";
import type { DeviceModel, TurnPart } from "@company/shared";
import type { Runtime } from "../../app/runtime.ts";
import type { Reader } from "../../database/actors.ts";
import { enterAs } from "../../database/gate.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import type { DeviceInUse } from "../models/open-model.service.ts";
import { REPLY_LIMIT } from "../models/request.client.ts";
import { answersIn } from "../runs/history.rules.ts";
import { picturesOf } from "../runs/pictures.rules.ts";
import type { Seen } from "../runs/pictures.schemas.ts";
import { howToShow } from "../runs/pictures.text.ts";
import type { ContentOf } from "../runs/runs.schemas.ts";
import type { TurnOf } from "./turns.repository.ts";
import { savedBegin, savedResult } from "./turns.schemas.ts";

/** How often a worker looks for the next part. It waits longer while nothing comes. */
const SOONEST_MS = 100;
const LATEST_MS = 1000;

interface Turn {
  id: string;
  on: DeviceInUse;
  /** What its last request asked, without the instructions. */
  prompt: LanguageModelV4Prompt;
  /** How many parts came and how many results went down. */
  heard: number;
  told: number;
  /**
   * Every call so far, those of the last step, and those of them whose result has not gone down. The
   * harness itself has the results of its own.
   */
  calls: Set<string>;
  last: Set<string>;
  waiting: Set<string>;
  /** Up to where its harness has read. */
  read: Read;
  /** Something new ends it. What it still says comes first. */
  isClosing: boolean;
  isOver: boolean;
}

/** The last event and the note about the person that a request had. */
type Read = Pick<ContentOf<"step">, "seen" | "note">;

type StepPart = Extract<TurnPart, { kind: "step" }>;
/** It only says what an answer cost whose calls came before. */
const isCost = ({ text, calls, isLast }: StepPart) => !isLast && !text && calls.length === 0;
type Cost = DeviceModel & { tokens: { input: number; output: number } };

/** What the harness says about a call that it makes with a tool of its own. */
export type Word = Extract<TurnPart, { kind: "asks" | "did" }>;
const isWord = (part: TurnPart): part is Word => part.kind === "asks" || part.kind === "did";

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
 * the worker. A look back has the negative number of its attempt as the claim, and a draft its
 * recording. Both hold no run, so they never wait for the device.
 */
export function deviceTurns({
  runtime: { database },
  workspaceId,
  reader,
  claim,
  isHeld,
}: {
  runtime: Runtime;
  workspaceId: string;
  reader: Reader;
  claim: TurnOf;
  /** Whether the work still goes on and is that of this worker. */
  isHeld: (records: WorkspaceRecords) => Promise<boolean>;
}) {
  const personId = "userId" in reader ? reader.userId : reader.privateTo;
  const run = "runId" in claim ? claim : null;
  let turn: Turn | null = null;
  /** What the harness said about its own calls while a worker that was lost had the run. */
  let left: Array<Word> = [];
  let isRefused = false;
  /** Whether the harness had begun something that no saved step says. */
  let hasStarted = false;
  let isWaiting = false;
  /** Whether a turn has closed for something new, and more can have come meanwhile. */
  let hasClosed = false;
  /** What the harness has written of the next step so far. That step can come without it. */
  let draft = "";
  /** The session that ends with the last step. */
  let session: string | null = null;
  let read = ASIDE.read;
  /** What answers cost that no step says yet. */
  let cost: Cost | null = null;
  const addCost = ({ picked }: DeviceInUse, { tokens: { input, output } }: StepPart) => {
    const before = cost?.tokens ?? { input: 0, output: 0 };
    cost = {
      ...picked,
      tokens: { input: before.input + (input ?? 0), output: before.output + (output ?? 0) },
    };
  };

  const asPerson = <T>(work: (turns: WorkspaceRecords["turns"]) => Promise<T>) => {
    if (personId === null) {
      throw new Error("A shared thread has no device");
    }
    return database.inWorkspace({ workspaceId, userId: personId }, ({ turns }) => work(turns));
  };

  /** Does nothing and returns null once the run was stopped or another worker has it. */
  const whileHeld = <T>(work: (turns: WorkspaceRecords["turns"]) => Promise<T>) =>
    enterAs(database, workspaceId, reader, async ({ records }) =>
      personId !== null && (await isHeld(records))
        ? records.actingAs(personId, () => work(records.turns))
        : null,
    );

  /**
   * Why the plan or key failed, also when nobody has read that yet, because a message can have ended the
   * turn before, or null once its person tried again. Comes before anything that deletes a turn. Needs
   * `hold`, so that no part comes after it.
   */
  const readRefusal = async ({ actingAs, turns }: WorkspaceRecords) => {
    const refusal = personId === null ? null : await actingAs(personId, () => turns.refusal(claim));
    isRefused = refusal !== null;
    return refusal;
  };

  /**
   * Gives the run back until the device reports again, together with what `finish` saves. The device is
   * locked first, so that a report comes either before this, which is then `back`, or after it and wakes
   * the run. `refused` when the plan or key failed meanwhile, because then the run has to pause and no
   * report may wake it. `lost` when the run was stopped or another worker has it.
   */
  const letGo = (
    deviceId: string,
    finish: (records: WorkspaceRecords) => Promise<void> = async () => undefined,
  ): Promise<"waits" | "back" | "refused" | "lost"> =>
    enterAs(database, workspaceId, reader, async ({ records }) => {
      if (personId === null) {
        throw new Error("A shared thread has no device");
      }
      const { runs, claims, turns, devices } = records;
      const isReady = await records.actingAs(personId, () => devices.lockReady(deviceId));
      if (isReady !== false) {
        return "back";
      }
      const latest = await runs.hold(claim.conversationId);
      if (!run || latest?.id !== run.runId || !(await claims.holds(run))) {
        return "lost";
      }
      const open = turn;
      const news =
        open && (await records.actingAs(personId, () => turns.news(open.id, open.heard + 1)));
      if (news?.part) {
        // It came back for a moment.
        return "back";
      }
      if (await readRefusal(records)) {
        return "refused";
      }
      await finish(records);
      await records.actingAs(personId, () => turns.end(claim));
      await claims.waitForDevice(run, { deviceId, hasStarted });
      return "waits";
    }).then((outcome) => {
      if (outcome === "waits") {
        turn = null;
        isWaiting = true;
      }
      return outcome;
    });

  /** Sends each result once, with its picture. Without its turn, the next request begins one that has them all. */
  async function tell(open: Turn, answers: Answers, pictures: Array<Seen>) {
    const results = [...answers].filter(([callId]) => open.waiting.has(callId));
    if (results.length === 0) {
      return;
    }
    const parts = results.map(([callId, output], index) => {
      const seen = pictures.find((it) => it.callId === callId);
      const picture = seen ? { tool: seen.tool, fileId: seen.fileId } : null;
      return {
        number: open.told + index + 1,
        result: savedResult.parse({ callId, output, picture }),
      };
    });
    if (await whileHeld((turns) => turns.answer(claim, open.id, parts))) {
      open.told += parts.length;
      for (const [callId] of results) {
        open.waiting.delete(callId);
      }
    } else {
      turn = null;
    }
  }

  /**
   * Lets the device end the turn for something new. Codex can run calls of its own beside the last one,
   * and this may not have heard of them. Returns whether a step comes first, and otherwise lets the turn
   * go, also after Stop. A new one looks by itself whether the device is away.
   */
  async function close(open: Turn, signal: AbortSignal | undefined): Promise<boolean> {
    if (await hasStep(open, signal)) {
      return true;
    }
    turn = null;
    hasClosed = true;
    return false;
  }

  async function hasStep(open: Turn, signal: AbortSignal | undefined): Promise<boolean> {
    if (!open.isClosing) {
      open.isClosing = true;
      const part = { number: open.told + 1, result: { isClosing: true as const } };
      if (!(await whileHeld((turns) => turns.answer(claim, open.id, [part])))) {
        return false;
      }
      open.told += 1;
    }
    let wait = SOONEST_MS;
    for (;;) {
      const news = await asPerson((turns) => turns.news(open.id, open.heard + 1));
      const { part } = news ?? {};
      if (part?.kind === "step" && (part.isLast || part.calls.length > 0 || part.text.trim())) {
        return true;
      }
      open.heard += part ? 1 : 0;
      if (part?.kind === "step") {
        addCost(open.on, part);
      } else if (part?.kind === "refused") {
        isRefused = true;
      }
      if (
        part?.kind === "failed" ||
        (part?.kind === "refused" && part.isOver) ||
        (!part &&
          (!news || news.isAway || news.isLost || !(await whileHeld(() => Promise.resolve(true)))))
      ) {
        return false;
      }
      if (!part) {
        await sleep(wait, undefined, signal ? { signal } : {}).catch(() => undefined);
        wait = Math.min(wait * 2, LATEST_MS);
      }
      if (signal?.aborted) {
        return false;
      }
    }
  }

  async function begin(
    on: DeviceInUse,
    { prompt, tools = [] }: LanguageModelV4CallOptions,
    { own, from, pictures, read: known }: Session,
  ): Promise<Turn | keyof typeof failures> {
    const { deviceId, harness, model } = on.picked;
    const messages = withoutSystem(prompt);
    const news = messages.findLastIndex(({ role }) => role === "assistant") + 1;
    const sent = JSON.stringify({
      conversationId: claim.conversationId,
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
    });
    if (Buffer.byteLength(sent) > DEVICE_MESSAGE_LIMIT - DEVICE_ENVELOPE) {
      return "too_long";
    }
    if ((await letGo(deviceId)) !== "back") {
      return "retry";
    }
    const next = savedBegin.parse(JSON.parse(sent));
    const id = randomUUID();
    const begun = await enterAs(database, workspaceId, reader, async ({ records }) => {
      await records.turns.holdTree(claim.conversationId);
      await records.runs.hold(claim.conversationId);
      if (personId === null || !(await isHeld(records))) {
        return { isBegun: false };
      }
      const last = await records.actingAs(personId, () =>
        records.turns.begin(claim, { id, deviceId, begin: next }),
      );
      isRefused = last !== null;
      return { isBegun: last === null };
    });
    return begun.isBegun
      ? {
          id,
          on,
          prompt: messages,
          heard: 0,
          told: 0,
          calls: new Set(),
          last: new Set(),
          waiting: new Set(),
          read: known,
          isClosing: false,
          isOver: false,
        }
      : "retry";
  }

  /** The turn under way with the results of its last step, or a new one. */
  async function turnFor(on: DeviceInUse, options: LanguageModelV4CallOptions, wanted: Session) {
    const prompt = withoutSystem(options.prompt);
    const isSame = turn !== null && modelKey(turn.on.picked) === modelKey(on.picked);
    const answers = turn && isSame && !turn.isClosing ? onlyAnswers(turn, prompt) : null;
    if (turn && answers) {
      turn.prompt = prompt;
      turn.read = wanted.read;
      await tell(turn, answers, wanted.pictures);
    } else if (!turn || !isSame || turn.isOver) {
      turn = null;
    } else if (!(await close(turn, options.abortSignal)) && wanted !== ASIDE) {
      // The next request reads the thread again.
      return "retry";
    }
    if (turn) {
      return turn;
    }
    options.abortSignal?.throwIfAborted();
    const begun = await begin(on, options, wanted);
    turn = typeof begun === "string" ? null : begun;
    return begun;
  }

  async function* answer(
    on: DeviceInUse,
    options: LanguageModelV4CallOptions,
    wanted: Session,
  ): AsyncGenerator<LanguageModelV4StreamPart> {
    // Before the last turn ends, which can take a while. Its words are saved by now.
    draft = "";
    yield { type: "stream-start", warnings: [] };
    const open = await turnFor(on, options, wanted);
    // Without tools, as for a summary, only the step that ends the turn counts.
    const isWhole = !options.tools?.length;
    let failure: keyof typeof failures | null = typeof open === "string" ? open : null;
    let size = 0;
    let wait = SOONEST_MS;
    while (typeof open !== "string" && !failure) {
      const news = await asPerson((turns) => turns.news(open.id, open.heard + 1));
      const { part } = news ?? {};
      if (part?.kind === "step" && isCost(part)) {
        addCost(on, part);
        open.heard += 1;
        continue;
      }
      if (part && part.kind !== "step") {
        open.heard += 1;
        if (part.kind === "refused") {
          isRefused = true;
          failure = part.isOver ? "failed" : null;
        } else if (part.kind === "failed") {
          failure = part.reason;
        } else if (part.kind === "begun") {
          hasStarted = true;
        }
        continue;
      }
      if (!part && news?.isAway) {
        failure = (await letGo(on.picked.deviceId)) === "back" ? null : "retry";
        continue;
      }
      if (part ? repeatsCall(open, part) : !news || news.isLost) {
        failure = part ? "failed" : "retry";
        continue;
      }
      if (part) {
        size += part.text.length + part.calls.reduce((sum, { input }) => sum + input.length, 0);
        if (size > REPLY_LIMIT) {
          failure = "failed";
          continue;
        }
        if (!part.isLast && !part.calls.length && (isWhole || !part.text.trim())) {
          addCost(on, part);
          open.heard += 1;
          continue;
        }
        if (part.text.trim()) {
          yield { type: "text-start", id: "0" };
          yield { type: "text-delta", id: "0", delta: part.text };
          yield { type: "text-end", id: "0" };
        }
        open.heard += 1;
        open.isOver = part.isLast;
        hasStarted = !part.isLast;
        session = part.session;
        read = open.read;
        open.last = new Set(part.calls.map(({ callId }) => callId));
        open.waiting = new Set(part.calls.flatMap((it) => (it.tool === MAC ? [] : [it.callId])));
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
      if (!isWhole && news?.text.trim() && news.text !== draft) {
        draft = news.text;
        wait = SOONEST_MS;
      }
      await sleep(wait, undefined, options.abortSignal ? { signal: options.abortSignal } : {});
      wait = Math.min(wait * 2, LATEST_MS);
    }
    // Its rows stay until the next turn or the end of the run, because they say why it failed.
    turn = null;
    yield { type: "error", error: failures[failure ?? "retry"] };
  }

  return {
    /** The device as one more model for `requestModel`. Each request is one step. */
    ask: (on: DeviceInUse, wanted: () => Session) => ({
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
          const parts = answer(on, options, wanted());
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
    }),

    /** What the turn under way runs on. Null once its last step came. */
    openOn: () => (turn && !turn.isOver ? turn.on : null),

    /**
     * Lets the harness go on to the other calls of a step while some have no result yet. The last results
     * wait for the next request, because only that knows whether something new ends the turn. The
     * harness would ask its model without it.
     */
    passOn: async () => {
      const open = turn;
      if (!run || !open?.waiting.size || open.isOver) {
        return;
      }
      const last = await enterAs(database, workspaceId, reader, ({ records }) =>
        records.events.lastStep(run.runId),
      );
      const answers = last && answersIn(last.step.messages, last.results);
      if (answers && [...open.last].some((callId) => !answers.has(callId))) {
        await tell(open, answers, picturesOf(last.results));
      }
    },

    /** Reads what the turn of a worker that was lost had said. Nothing more can come of it. */
    pickUp: async () => {
      if (personId !== null) {
        const parts = await asPerson((turns) => turns.left(claim));
        left = parts.filter(isWord);
        isRefused = parts.some((part) => part.kind === "refused");
      }
    },

    /** Whether the plan or key of the person does not work now. Another request must not go out then. */
    isRefused: () => isRefused,

    readRefusal,

    letGo,

    /** Whether the run waits for its device now. This worker has nothing more to do with it. */
    isWaiting: () => isWaiting,

    session: () => session,

    draft: () => draft,

    /** What the model had read that made the last step. */
    read: () => read,

    /**
     * Before a request that takes no step with calls, such as a summary. Returns whether the turn under
     * way still has one, which then has to come first.
     */
    isBehind: async (signal: AbortSignal) =>
      turn !== null && !turn.isOver && (await close(turn, signal)),

    /** Whether a turn has closed since the last look. The thread has to be read again then. */
    takeClosed: () => {
      const taken = hasClosed;
      hasClosed = false;
      return taken;
    },

    /** What answers cost that no step says, once. */
    takeCost: () => {
      const taken = cost;
      cost = null;
      return taken;
    },

    /**
     * Waits for the next word about the calls of the last step. Null when none will come, `away` when
     * nobody hears from the device, and `lost` when the run is over or another worker has it.
     */
    nextWord: async (signal: AbortSignal): Promise<Word | "lost" | "away" | null> => {
      const said = left.shift();
      if (said) {
        return said;
      }
      const open = turn;
      let wait = SOONEST_MS;
      while (open) {
        const news = await asPerson((turns) => turns.news(open.id, open.heard + 1));
        if (news?.part) {
          const { part } = news;
          if (part.kind === "refused" && !part.isOver) {
            open.heard += 1;
            isRefused = true;
            continue;
          }
          if (part.kind === "step" && isCost(part)) {
            open.heard += 1;
            addCost(open.on, part);
            continue;
          }
          if (!isWord(part)) {
            return null;
          }
          open.heard += 1;
          return part;
        }
        if (
          signal.aborted ||
          !run ||
          !(await enterAs(database, workspaceId, reader, ({ records }) =>
            records.claims.holds(run),
          ))
        ) {
          return "lost";
        }
        if (news?.isAway) {
          return "away";
        }
        if (!news || news.isLost) {
          return null;
        }
        await sleep(wait, undefined, { signal }).catch(() => undefined);
        wait = Math.min(wait * 2, LATEST_MS);
      }
      return null;
    },

    /**
     * Says whether a call may run, in the transaction that also saves this. Returns false when the
     * harness does not wait for it any more.
     */
    decide: async (
      { actingAs, turns }: WorkspaceRecords,
      callId: string,
      verdict: { isAllowed: boolean; message: string },
    ) => {
      const open = turn;
      if (!open || personId === null) {
        return false;
      }
      const part = { number: open.told + 1, result: { callId, ...verdict } };
      const isTold = await actingAs(personId, () => turns.answer(claim, open.id, [part]));
      open.told += isTold ? 1 : 0;
      turn = isTold ? open : null;
      return isTold;
    },

    /**
     * Nothing is left to read. In the transaction that pauses the run, or once this worker is done with
     * it. Another one that took it since still has to read what the turn had said.
     */
    end: async (records?: WorkspaceRecords) => {
      turn = null;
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
    },
  };
}

/** Results are told apart by their call, so a harness that uses an ID again would mix them up. */
const repeatsCall = ({ calls }: Turn, part: StepPart) =>
  part.calls.some(({ callId }) => calls.has(callId)) ||
  new Set(part.calls.map(({ callId }) => callId)).size < part.calls.length;
