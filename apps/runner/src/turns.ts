import {
  DEVICE_ENVELOPE,
  DEVICE_GONE_SECONDS,
  DEVICE_MESSAGE_LIMIT,
  STEP_LIMIT,
  turnPart,
} from "@company/shared";
import type {
  DeviceHarness,
  FromDevice,
  ToDevice,
  TurnBegin,
  TurnPart,
  TurnResult,
} from "@company/shared";
import { isHarnessFailure } from "./harness.ts";
import type { Failure, Harness, Input } from "./harness.ts";

/** How often Runhall hears what the model has written so far. */
const DRAFT_MS = 400;
/** How often Runhall hears what this computer offers, because a person can install or sign in. */
const REPORT_MS = 10 * 60_000;
/** How often this looks whether Runhall is gone. */
const LOOK_MS = 5000;
type Send = (message: FromDevice) => void;

/** What Runhall says to a call, which can come before the harness asks for it. */
function newAnswer() {
  const answer = Promise.withResolvers<TurnResult>();
  // Nobody may ask for it before the turn is over.
  answer.promise.catch(() => undefined);
  return answer;
}

interface Turn {
  id: string;
  begin: TurnBegin;
  /** The number of its last part, and those that Runhall has not confirmed. */
  sent: number;
  waiting: Map<number, TurnPart>;
  /** The number of the last result. */
  heard: number;
  /** Brings what Runhall sends to the harness, one after the other. */
  line: Promise<void>;
  /** What takes an input. The harness names it once it can. */
  taker: PromiseWithResolvers<(input: Input) => Promise<void>>;
  /** Whether the harness must not ask its model anything more. */
  isRefused: boolean;
  results: Map<string, ReturnType<typeof newAnswer>>;
  draft: { text: string; timer: NodeJS.Timeout } | null;
  /** Nothing more comes from the harness. The turn stays until Runhall has everything. */
  isOver: boolean;
  stop: AbortController;
}

/**
 * The turns that this computer works on. They outlast a connection: whatever Runhall has not
 * confirmed goes out again over the next one.
 */
export function openTurns(
  harnesses: Array<Harness>,
  { say, stayAwake }: { say: (line: string) => void; stayAwake: () => () => void },
) {
  const turns = new Map<string, Turn>();
  /** What each turn used so far. It stays when the turn is given up, until the next connection. */
  const usages = new Map<string, Extract<FromDevice, { type: "usage" }>>();
  let send: Send | null = null;
  let sleep: (() => void) | null = null;
  let reports: NodeJS.Timeout | undefined;
  let newest = 0;
  let reported: Array<DeviceHarness> = [];
  /** By the clock on the wall, because the time that the computer slept counts too. */
  let heardAt = Date.now();
  /** Only while it has turns. */
  let looking: NodeJS.Timeout | undefined;

  function lookAfterSleep() {
    const isBusy = [...turns.values()].some(({ isOver }) => !isOver);
    if (isBusy) {
      sleep ??= stayAwake();
    } else {
      sleep?.();
      sleep = null;
    }
  }

  const resultOf = ({ results }: Turn, callId: string) => {
    const answer = results.get(callId) ?? newAnswer();
    results.set(callId, answer);
    return answer;
  };

  /**
   * An input goes to the harness before the results that come after it, so that its model has read it when
   * it goes on.
   */
  function pass(turn: Turn, given: Extract<ToDevice, { type: "result" }>["result"]) {
    if ("callId" in given) {
      turn.line = turn.line.then(() => {
        resultOf(turn, given.callId).resolve(given);
      });
      return;
    }
    turn.line = turn.line
      .then(async () => {
        const take = await turn.taker.promise;
        if (!turn.isOver && !turn.isRefused) {
          await take(given);
        }
      })
      // The harness is ending, and says so itself.
      .catch(() => undefined);
  }

  /** Ends the work of the harness. */
  function finish(turn: Turn) {
    if (turn.isOver) {
      return;
    }
    turn.isOver = true;
    clearTimeout(turn.draft?.timer);
    turn.stop.abort();
    for (const { reject } of turn.results.values()) {
      reject(new Error("The turn is over"));
    }
    lookAfterSleep();
  }

  /**
   * Runhall does not wait for these any more, so nothing more may happen here. It never hears what they
   * had not sent.
   */
  function letGo() {
    if (Date.now() - heardAt < DEVICE_GONE_SECONDS * 1000) {
      return;
    }
    for (const turn of turns.values()) {
      finish(turn);
    }
    turns.clear();
    clearInterval(looking);
    looking = undefined;
  }

  function add(turn: Turn, part: TurnPart) {
    clearTimeout(turn.draft?.timer);
    turn.draft = null;
    turn.sent += 1;
    turn.waiting.set(turn.sent, part);
    send?.({ type: "part", turnId: turn.id, number: turn.sent, part });
  }

  function fail(turn: Turn, part: Failure) {
    if (!turn.isOver) {
      add(turn, part);
      finish(turn);
      if (part.kind === "refused") {
        void report();
      }
    }
  }

  async function report() {
    const to = send;
    newest += 1;
    const number = newest;
    clearTimeout(reports);
    const offers = await Promise.all(harnesses.map((harness) => harness.report()));
    // One that began later knows better, also on another connection.
    if (to && send === to && number === newest) {
      to({ type: "report", harnesses: offers });
      reported = offers;
      clearTimeout(reports);
      reports = setTimeout(() => void report(), REPORT_MS).unref();
    }
  }

  async function start(turn: Turn) {
    const { begin, id, stop } = turn;
    const harness = harnesses.find(({ name }) => name === begin.harness);
    const heard = (callId: string) =>
      turn.isOver ? Promise.reject(new Error("The turn is over")) : resultOf(turn, callId).promise;
    try {
      await harness?.run(begin, {
        signal: stop.signal,
        result: async (callId) => {
          const result = await heard(callId);
          if (!("output" in result)) {
            throw new Error("Runhall sent no output");
          }
          return result.output;
        },
        onInput: turn.taker.resolve,
        ask: async (asks) => {
          if (turn.results.has(asks.callId)) {
            throw new Error("This was asked about before");
          }
          if (!turn.isOver) {
            add(turn, { kind: "asks", ...asks });
          }
          const result = await heard(asks.callId);
          // It answers this question, and not the next call with the same ID.
          turn.results.delete(asks.callId);
          if (!("isAllowed" in result)) {
            throw new Error("Runhall did not decide");
          }
          return result;
        },
        did: (did) => {
          if (!turn.isOver) {
            add(turn, { kind: "did", ...did });
          }
        },
        refused: (refusal) => {
          turn.isRefused = true;
          if (!turn.isOver) {
            add(turn, { kind: "refused", ...refusal, isOver: false });
          }
        },
        draft: (text) => {
          if (turn.isOver || text.length > STEP_LIMIT) {
            return;
          }
          if (turn.draft) {
            turn.draft.text = text;
            return;
          }
          const draft = {
            text,
            timer: setTimeout(() => {
              turn.draft = null;
              send?.({ type: "draft", turnId: id, number: turn.sent + 1, text: draft.text });
            }, DRAFT_MS),
          };
          turn.draft = draft;
        },
        // Also when the turn is over, because it still cost that.
        usage: (models) => {
          const usage = { type: "usage", turnId: id, models } as const;
          usages.set(id, usage);
          send?.(usage);
        },
        step: (step) => {
          if (turn.isOver) {
            return;
          }
          const { data: part } = turnPart.safeParse({ kind: "step", ...step });
          if (
            !part ||
            Buffer.byteLength(JSON.stringify(part)) > DEVICE_MESSAGE_LIMIT - DEVICE_ENVELOPE
          ) {
            say("An answer was too large for Runhall.");
            fail(turn, { kind: "failed", reason: "failed" });
            return;
          }
          add(turn, part);
          if (step.isLast) {
            finish(turn);
          }
        },
      });
      if (reported.some((it) => it.harness === begin.harness && it.state !== "ready")) {
        // Its person has signed in since.
        void report();
      }
      // A harness that ended without its last step has lost something on the way.
      fail(turn, { kind: "failed", reason: "retry" });
    } catch (error) {
      if (!turn.isOver) {
        say("A turn failed. " + (error instanceof Error ? error.message : ""));
        fail(turn, isHarnessFailure(error) ? error.part : { kind: "failed", reason: "retry" });
      }
    }
  }

  return {
    /** Runhall listens on a new connection. It first hears which turns are still here. */
    connected: async (to: Send) => {
      letGo();
      heardAt = Date.now();
      send = to;
      to({
        type: "resume",
        turns: [...turns.values()].map(({ id, heard }) => ({ turnId: id, heard })),
      });
      for (const [id, usage] of usages) {
        to(usage);
        if (!turns.has(id)) {
          usages.delete(id);
        }
      }
      for (const { id, waiting } of turns.values()) {
        for (const [number, part] of waiting) {
          to({ type: "part", turnId: id, number, part });
        }
      }
      await report();
    },

    disconnected: () => {
      send = null;
    },

    /** Any word of Runhall. What was on its way while the computer slept must not start anything. */
    heard: () => {
      letGo();
      heardAt = Date.now();
    },

    take: (message: Exclude<ToDevice, { type: "ping" | "report" }>) => {
      const { turnId } = message;
      const turn = turns.get(turnId);
      if (message.type === "begin" && !turn) {
        const begun: Turn = {
          id: turnId,
          begin: message.begin,
          sent: 0,
          waiting: new Map(),
          heard: 0,
          line: Promise.resolve(),
          taker: Promise.withResolvers(),
          isRefused: false,
          results: new Map(),
          draft: null,
          isOver: false,
          stop: new AbortController(),
        };
        turns.set(turnId, begun);
        looking ??= setInterval(letGo, LOOK_MS).unref();
        add(begun, { kind: "begun" });
        lookAfterSleep();
      }
      if (!turn) {
        return;
      }
      if (message.type === "ack") {
        // Only now, because a turn that Runhall sends again must not have cost anything.
        if (turn.waiting.delete(message.number) && message.number === 1) {
          void start(turn);
        }
      } else if (message.type === "result" && message.number > turn.heard) {
        turn.heard = message.number;
        pass(turn, message.result);
      } else if (message.type === "stop") {
        finish(turn);
        turns.delete(turnId);
        usages.delete(turnId);
        if (turns.size === 0) {
          clearInterval(looking);
          looking = undefined;
        }
      }
    },

    /** Says again what this computer offers. */
    report,

    /** The runner stops, and everything it runs with it. */
    end: () => {
      clearTimeout(reports);
      clearInterval(looking);
      for (const turn of turns.values()) {
        finish(turn);
      }
      turns.clear();
    },
  };
}
export type Turns = ReturnType<typeof openTurns>;
