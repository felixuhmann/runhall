import { DEVICE_ENVELOPE, DEVICE_MESSAGE_LIMIT, STEP_LIMIT, turnPart } from "@company/shared";
import type { FromDevice, TurnPart, TurnResult, TurnUsage } from "@company/shared";
import type { Failure } from "../harnesses/harness.ts";
import type { TurnLine } from "./turn.ts";

/** How often Runhall hears what the model has written so far. */
const DRAFT_MS = 400;

const over = () => new Error("The turn is over");

/** What Runhall says to the calls of a turn, each of which can come before the harness asks for it. */
function answers() {
  const all = new Map<string, PromiseWithResolvers<TurnResult>>();
  const of = (callId: string) => {
    let answer = all.get(callId);
    if (!answer) {
      answer = Promise.withResolvers<TurnResult>();
      // Nobody may ask for it before the turn is over.
      answer.promise.catch(() => undefined);
      all.set(callId, answer);
    }
    return answer;
  };
  return {
    of,
    has: (callId: string) => all.has(callId),
    forget: (callId: string) => all.delete(callId),
    end: () => {
      for (const { reject } of all.values()) {
        reject(over());
      }
    },
  };
}

/** The draft that Runhall hears at most every so often. */
function drafts(send: (text: string) => void) {
  let waiting: { text: string; timer: NodeJS.Timeout } | null = null;
  return {
    take: (text: string) => {
      if (waiting) {
        waiting.text = text;
        return;
      }
      const draft = {
        text,
        timer: setTimeout(() => {
          waiting = null;
          send(draft.text);
        }, DRAFT_MS),
      };
      waiting = draft;
    },
    drop: () => {
      clearTimeout(waiting?.timer);
      waiting = null;
    },
  };
}

/**
 * One turn on its way to Runhall. It counts its parts and keeps each until Runhall confirms it. It
 * stays after the harness is done, until Runhall has everything.
 */
export function openDelivery(
  turnId: string,
  {
    send,
    say,
    onUsage,
    onOver,
  }: {
    /** Does nothing while there is no connection. */
    send: (message: FromDevice) => void;
    say: (line: string) => void;
    onUsage: (models: TurnUsage) => void;
    /** Nothing more comes from the harness. */
    onOver: () => void;
  },
) {
  /** The number of its last part, and those that Runhall has not confirmed. */
  let sent = 0;
  const waiting = new Map<number, TurnPart>();
  /** The number of the last result. */
  let heard = 0;
  let isOver = false;
  const results = answers();
  const closing = new AbortController();
  const stop = new AbortController();
  const draft = drafts((text) => {
    send({ type: "draft", turnId, number: sent + 1, text });
  });

  function add(part: TurnPart) {
    if (isOver) {
      return;
    }
    draft.drop();
    sent += 1;
    waiting.set(sent, part);
    send({ type: "part", turnId, number: sent, part });
  }

  /** Ends the work of the harness. */
  function finish() {
    if (isOver) {
      return;
    }
    isOver = true;
    draft.drop();
    stop.abort();
    results.end();
    onOver();
  }

  function fail(part: Failure) {
    add(part);
    finish();
  }

  const heardFor = (callId: string) =>
    isOver ? Promise.reject<TurnResult>(over()) : results.of(callId).promise;

  const line: TurnLine = {
    closing: closing.signal,
    signal: stop.signal,
    result: async (callId) => {
      const result = await heardFor(callId);
      if (!("picture" in result)) {
        throw new Error("Runhall sent no output");
      }
      return result;
    },
    ask: async (asks) => {
      if (results.has(asks.callId)) {
        throw new Error("This was asked about before");
      }
      add({ kind: "asks", ...asks });
      const result = await heardFor(asks.callId);
      // It answers this question, and not the next call with the same ID.
      results.forget(asks.callId);
      if (!("isAllowed" in result)) {
        throw new Error("Runhall did not decide");
      }
      return result;
    },
    did: (did) => {
      add({ kind: "did", ...did });
    },
    refused: (refusal) => {
      add({ kind: "refused", ...refusal, isOver: false });
    },
    draft: (text) => {
      if (!isOver && text.length <= STEP_LIMIT) {
        draft.take(text);
      }
    },
    // Also when the turn is over, because it still cost that.
    usage: onUsage,
    step: (step) => {
      if (isOver) {
        return;
      }
      const { data: part } = turnPart.safeParse({ kind: "step", ...step });
      const room = DEVICE_MESSAGE_LIMIT - DEVICE_ENVELOPE;
      if (!part || Buffer.byteLength(JSON.stringify(part)) > room) {
        say("An answer was too large for Runhall.");
        fail({ kind: "failed", reason: "failed" });
        return;
      }
      add(part);
      if (step.isLast) {
        finish();
      }
    },
  };

  return {
    line,
    isOver: () => isOver,
    /** The first part. The harness starts only after Runhall has it. */
    begin: () => {
      add({ kind: "begun" });
    },
    fail,
    finish,
    /** Runhall has this part. Returns false when it had it before. */
    confirm: (number: number) => waiting.delete(number),
    /** Takes a result. Of two that crossed, the older one says nothing new. */
    take: (number: number, result: TurnResult) => {
      if (number <= heard) {
        return;
      }
      heard = number;
      if ("isClosing" in result) {
        closing.abort();
      } else {
        results.of(result.callId).resolve(result);
      }
    },
    /** How far Runhall was heard, which it learns over a new connection. */
    heard: () => heard,
    sendAgain: () => {
      for (const [number, part] of waiting) {
        send({ type: "part", turnId, number, part });
      }
    },
  };
}
export type Delivery = ReturnType<typeof openDelivery>;
