import type {
  DeviceHarness,
  HarnessName,
  PlanFailure,
  TurnBegin,
  TurnPart,
  TurnResult,
  TurnUsage,
} from "@company/shared";

type Part<Kind extends TurnPart["kind"]> = Extract<TurnPart, { kind: Kind }>;
type Step = Omit<Part<"step">, "kind">;
type Did = Omit<Part<"did">, "kind">;
type Verdict = Extract<TurnResult, { isAllowed: boolean }>;
type Result = Extract<TurnResult, { picture: unknown }>;
export type Failure = Part<"failed" | "refused">;

/** What a harness has of its turn. */
export interface TurnIO {
  /** The whole text so far of the step that the model writes. */
  draft: (text: string) => void;
  /** Sends a step once it is complete. Waits for nothing, so that calls can run meanwhile. */
  step: (step: Step) => void;
  /**
   * What Runhall says to a call, whether the harness asks before or after that arrives. Codex never gets
   * a picture with it. Rejects when the turn is over.
   */
  result: (callId: string) => Promise<Omit<Result, "callId">>;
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
  /**
   * Aborts when the turn should end for something new. The harness then takes no call of Runhall any
   * more, says what becomes of each call of its own and fails. A script of Codex can still have its
   * model answer first.
   */
  closing: AbortSignal;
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

/** How a turn ends that Runhall closes. It begins the next one from the history. */
export const closed = () => failed("retry", "Runhall has something new");

/** The file is not what the card was about any more. */
export const CHANGED_NOW = "The file changed at this moment. Nothing was done.";
