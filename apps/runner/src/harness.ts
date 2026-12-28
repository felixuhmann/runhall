import type { DeviceHarness, HarnessName, TurnBegin, TurnPart, TurnResult } from "@company/shared";

type Step = Omit<Extract<TurnPart, { kind: "step" }>, "kind">;
type Reason = Extract<TurnPart, { kind: "failed" }>["reason"];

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
  result: (callId: string) => Promise<TurnResult["output"]>;
  /** Aborts when nobody waits for the turn any more. */
  signal: AbortSignal;
}

/** A coding tool on this computer. */
export interface Harness {
  name: HarnessName;
  /** Null when it is not ready here. */
  report: () => Promise<DeviceHarness | null>;
  /** Works on one turn, up to and with its last step. Fails with a `HarnessFailure` or any error. */
  run: (begin: TurnBegin, io: TurnIO) => Promise<void>;
}

/** Tells Runhall what may help. Any other error counts as `retry`. */
export class HarnessFailure extends Error {
  override readonly name = "HarnessFailure";
  readonly reason: Reason;
  constructor(reason: Reason, message: string) {
    super(message);
    this.reason = reason;
  }
}

export const isHarnessFailure = (error: unknown): error is HarnessFailure =>
  error instanceof Error && error.name === "HarnessFailure";
