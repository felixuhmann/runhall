import { DEVICE_GONE_SECONDS } from "@company/shared";
import type { FromDevice, ToDevice, TurnBegin } from "@company/shared";
import { isHarnessFailure } from "../harnesses/harness.ts";
import type { Failure, Harness } from "../harnesses/harness.ts";
import { openDelivery } from "./delivery.ts";
import type { Delivery } from "./delivery.ts";
import { openReports } from "./reports.ts";
import { harnessTurn } from "./turn.ts";
import type { TurnHost } from "./turn.ts";

/** How often this looks whether Runhall is gone. */
const LOOK_MS = 5000;

type Send = (message: FromDevice) => void;

/** Keeps the computer awake as long as this says that it is busy. */
function wakefulness(stayAwake: () => () => void) {
  let sleep: (() => void) | null = null;
  return (isBusy: boolean) => {
    if (isBusy) {
      sleep ??= stayAwake();
    } else {
      sleep?.();
      sleep = null;
    }
  };
}

/** Whether Runhall is still there. `letGo` comes once nobody has heard from it for too long. */
function presence(letGo: () => void) {
  /** By the clock on the wall, because the time that the computer slept counts too. */
  let heardAt = Date.now();
  let looking: NodeJS.Timeout | undefined;
  const look = () => {
    if (Date.now() - heardAt >= DEVICE_GONE_SECONDS * 1000) {
      letGo();
    }
  };
  return {
    heard: () => {
      look();
      heardAt = Date.now();
    },
    /** Only while there are turns. */
    watch: () => {
      looking ??= setInterval(look, LOOK_MS).unref();
    },
    unwatch: () => {
      clearInterval(looking);
      looking = undefined;
    },
  };
}

interface Computer extends TurnHost {
  say: (line: string) => void;
  stayAwake: () => () => void;
}

/** What starts a turn in its harness, and tells Runhall when it breaks off. */
function starting(
  harnesses: Array<Harness>,
  reports: ReturnType<typeof openReports>,
  { say, ...host }: Omit<Computer, "stayAwake">,
) {
  function fail(delivery: Delivery, part: Failure) {
    if (!delivery.isOver()) {
      delivery.fail(part);
      if (part.kind === "refused") {
        void reports.report();
      }
    }
  }

  return async (begin: TurnBegin, delivery: Delivery) => {
    const harness = harnesses.find(({ name }) => name === begin.harness);
    try {
      await harness?.run(begin, harnessTurn(delivery.line, host));
      if (reports.isOut(begin.harness)) {
        // Its person has signed in since.
        void reports.report();
      }
      // A harness that ended without its last step has lost something on the way.
      fail(delivery, { kind: "failed", reason: "retry" });
    } catch (error) {
      if (!delivery.isOver()) {
        say("A turn failed. " + (error instanceof Error ? error.message : ""));
        fail(delivery, isHarnessFailure(error) ? error.part : { kind: "failed", reason: "retry" });
      }
    }
  };
}

/**
 * The turns that this computer works on. They outlast a connection: whatever Runhall has not
 * confirmed goes out again over the next one.
 */
export function openTurns(harnesses: Array<Harness>, { stayAwake, ...host }: Computer) {
  const turns = new Map<string, { begin: TurnBegin; delivery: Delivery }>();
  /** What each turn used so far. It stays when the turn is given up, until the next connection. */
  const usages = new Map<string, Extract<FromDevice, { type: "usage" }>>();
  let send: Send | null = null;
  const reports = openReports(harnesses, { ...host, lineNow: () => send });
  const start = starting(harnesses, reports, host);
  const keepAwake = wakefulness(stayAwake);
  const lookAfterSleep = () => {
    keepAwake([...turns.values()].some(({ delivery }) => !delivery.isOver()));
  };

  function endAll() {
    for (const { delivery } of turns.values()) {
      delivery.finish();
    }
    turns.clear();
    runhall.unwatch();
  }
  /**
   * After that Runhall does not wait for them any more, so nothing more may happen here. It never hears
   * what they had not sent.
   */
  const runhall = presence(endAll);

  function begins(turnId: string, begin: TurnBegin) {
    const delivery = openDelivery(turnId, {
      send: (message) => send?.(message),
      say: host.say,
      onUsage: (models) => {
        const usage = { type: "usage", turnId, models } as const;
        usages.set(turnId, usage);
        send?.(usage);
      },
      onOver: lookAfterSleep,
    });
    turns.set(turnId, { begin, delivery });
    runhall.watch();
    delivery.begin();
    lookAfterSleep();
  }

  function stop(turnId: string, delivery: Delivery) {
    delivery.finish();
    turns.delete(turnId);
    usages.delete(turnId);
    if (turns.size === 0) {
      runhall.unwatch();
    }
  }

  return {
    /** Runhall listens on a new connection. It first hears which turns are still here. */
    connected: async (to: Send) => {
      runhall.heard();
      send = to;
      to({
        type: "resume",
        turns: [...turns].map(([turnId, { delivery }]) => ({ turnId, heard: delivery.heard() })),
      });
      for (const [id, usage] of usages) {
        to(usage);
        if (!turns.has(id)) {
          usages.delete(id);
        }
      }
      for (const { delivery } of turns.values()) {
        delivery.sendAgain();
      }
      await reports.report();
    },

    disconnected: () => {
      send = null;
    },

    /** Any word of Runhall. What was on its way while the computer slept must not start anything. */
    heard: runhall.heard,

    take: (message: Exclude<ToDevice, { type: "ping" | "report" }>) => {
      const { turnId } = message;
      const turn = turns.get(turnId);
      if (!turn) {
        if (message.type === "begin") {
          begins(turnId, message.begin);
        }
        return;
      }
      const { begin, delivery } = turn;
      if (message.type === "ack") {
        // Only now, because a turn that Runhall sends again must not have cost anything.
        if (delivery.confirm(message.number) && message.number === 1) {
          void start(begin, delivery);
        }
      } else if (message.type === "result") {
        delivery.take(message.number, message.result);
      } else if (message.type === "stop") {
        stop(turnId, delivery);
      }
    },

    /** Says again what this computer offers. */
    report: reports.report,

    /** The runner stops, and everything it runs with it. */
    end: () => {
      reports.end();
      endAll();
    },
  };
}
export type Turns = ReturnType<typeof openTurns>;
