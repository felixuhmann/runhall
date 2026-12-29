import { randomUUID } from "node:crypto";
import type {
  DeviceHarness,
  HarnessName,
  PlanFailure,
  ToDevice,
  TurnBegin,
  TurnPart,
  TurnResult,
  TurnUsage,
} from "@company/shared";
import { findProgram } from "./host.ts";
import type { Host } from "./host.ts";

type Part<Kind extends TurnPart["kind"]> = Extract<TurnPart, { kind: Kind }>;
type Step = Omit<Part<"step">, "kind">;
type Did = Omit<Part<"did">, "kind">;
type Verdict = Extract<TurnResult, { isAllowed: boolean }>;
type Result = Extract<TurnResult, { output: unknown }>;
/** What the model gets beside the results of its calls: new words of the person, or a picture. */
export type Input = Exclude<Extract<ToDevice, { type: "result" }>["result"], Verdict | Result>;
export type Failure = Part<"failed" | "refused">;

/** What a harness has of its turn. */
export interface TurnIO {
  /** The whole text so far of the step that the model writes. */
  draft: (text: string) => void;
  /** Sends a step once it is complete. Waits for nothing, so that calls can run meanwhile. */
  step: (step: Step) => void;
  /**
   * What Runhall says to a call, whether the harness asks before or after that arrives. Rejects when
   * the turn is over.
   */
  result: (callId: string) => Promise<Result["output"]>;
  /**
   * Names what takes the inputs that come during the turn, one after the other. It resolves once the
   * harness has the input, because the results that come after it wait for that.
   */
  onInput: (take: (input: Input) => Promise<void>) => void;
  /** Asks whether a call of its own may run now. Rejects as `result` does. */
  ask: (asks: Omit<Part<"asks">, "kind">) => Promise<Verdict>;
  /** Says what became of a call of its own. */
  did: (did: Did) => void;
  /**
   * Says that the plan or key does not work any more, while the answer under way and its calls still
   * end. The harness then asks its model nothing more, and fails with the same once they have.
   */
  refused: (refusal: Pick<Part<"refused">, "reason" | "resetsAt">) => void;
  /**
   * Says all that the turn has used so far of a plan. A key or a cloud account of the person says nothing.
   */
  usage: (models: TurnUsage) => void;
  /** Aborts when nobody waits for the turn any more. */
  signal: AbortSignal;
}

/** A coding tool on this computer. */
export interface Harness {
  name: HarnessName;
  /** What it can do here now. */
  report: () => Promise<DeviceHarness>;
  /** Works on one turn, up to and with its last step. Fails with a `HarnessFailure` or any error. */
  run: (begin: TurnBegin, io: TurnIO) => Promise<void>;
}

/** Tells Runhall what may help. Any other error counts as `retry`. */
export class HarnessFailure extends Error {
  override readonly name = "HarnessFailure";
  readonly part: Failure;
  constructor(part: Failure, message: string) {
    super(message);
    this.part = part;
  }
}

export const failed = (reason: Part<"failed">["reason"], message: string) =>
  new HarnessFailure({ kind: "failed", reason }, message);

export const isHarnessFailure = (error: unknown): error is HarnessFailure =>
  error instanceof Error && error.name === "HarnessFailure";

/** The plan or key does not work now. */
export const refused = (tool: string, reason: PlanFailure, resetsAt: string | null) =>
  new HarnessFailure(
    { kind: "refused", reason, resetsAt, isOver: true },
    `The plan or key of ${tool} does not work now: ${reason}`,
  );

/** Says at once that the plan or key refuses, but only once. The turn fails with the whole reason later. */
export function tellRefusal(io: TurnIO) {
  let isTold = false;
  return (problem: HarnessFailure | null) => {
    if (problem?.part.kind === "refused" && !isTold) {
      isTold = true;
      const { reason, resetsAt } = problem.part;
      io.refused({ reason, resetsAt });
    }
  };
}

/** What a harness got during its turn, until its model has read it. */
export function givenInputs() {
  let waiting: Array<{ id: string; position: number; isRead: boolean }> = [];
  let through = 0;
  return {
    /** Returns the ID under which the harness gets it. */
    give: (input: Input) => {
      const id = randomUUID();
      waiting.push({ id, position: "position" in input ? input.position : 0, isRead: false });
      return id;
    },
    /** The harness did not take it. */
    takeBack: (id: string) => {
      waiting = waiting.filter((it) => it.id !== id);
    },
    /** Its model gets this one with its next request. Returns false for anything else. */
    read: (id: string) => {
      const input = waiting.find((it) => it.id === id);
      if (input) {
        input.isRead = true;
      }
      while (waiting[0]?.isRead) {
        through = Math.max(through, waiting.shift()?.position ?? 0);
      }
      return input !== undefined;
    },
    through: () => through,
    /** Whether the harness has one that its model has not read. It would ask its model about it. */
    areWaiting: () => waiting.length > 0,
  };
}

/** Where the program of a harness is, or what is wrong with it. Its command has the same name. */
export async function installed(
  host: Host,
  harness: HarnessName,
  needs: string,
  env: NodeJS.ProcessEnv = {},
): Promise<string | DeviceHarness> {
  const program = await findProgram(host, harness);
  if (!program) {
    return { state: "missing", harness };
  }
  const version = /\d+\.\d+\.\d+/u.exec((await host.run(program, ["--version"], env)) ?? "")?.[0];
  return !version || version.localeCompare(needs, "en", { numeric: true }) < 0
    ? { state: "outdated", harness, version: version ?? "unknown", needs }
    : program;
}

/**
 * The one way in which a turn ends, whatever the reason. It shuts before `end` begins: from then on no
 * answer goes to the harness any more, because it would ask its model once more about it.
 */
export function endingOf(signal: AbortSignal, end: () => Promise<void>) {
  let isOver = false;
  let ending: Promise<void> | undefined;
  const stop = () => {
    isOver = true;
    ending ??= end();
    return ending;
  };
  const onAbort = () => void stop();
  signal.addEventListener("abort", onAbort, { once: true });
  if (signal.aborted) {
    onAbort();
  }
  return {
    stop,
    isOver: () => isOver,
    /** What `answer` brings, and nothing once the turn is over. */
    unlessOver: async <T>(answer: Promise<T>): Promise<T> => {
      try {
        const brought = await answer;
        if (!isOver) {
          return brought;
        }
      } catch (error) {
        if (!isOver) {
          throw error;
        }
      }
      return Promise.withResolvers<never>().promise;
    },
    /** The turn is through. Waits for the end, if it had to be ended. */
    settled: async () => {
      signal.removeEventListener("abort", onAbort);
      await ending;
    },
  };
}

/** The file is not what the card was about any more. */
export const CHANGED_NOW = "The file changed at this moment. Nothing was done.";

/**
 * The turns of a thread one after the other, because they work in the same folder. One without tools of
 * its own has nothing to do there, and no other waits for it.
 */
export function oneByOne(run: Harness["run"]): Harness["run"] {
  const turns = new Map<string, Promise<void>>();
  return async (begin, io) => {
    if (!begin.own) {
      await run(begin, io);
      return;
    }
    const { conversationId } = begin;
    const before = turns.get(conversationId);
    const now = (async () => {
      await before;
      if (!io.signal.aborted) {
        await run(begin, io);
      }
    })();
    const settled = now.catch(() => undefined);
    turns.set(conversationId, settled);
    await now.finally(() => {
      if (turns.get(conversationId) === settled) {
        turns.delete(conversationId);
      }
    });
  };
}
