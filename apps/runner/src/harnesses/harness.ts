import type {
  DeviceHarness,
  HarnessName,
  MacCall,
  PlanFailure,
  TurnBegin,
  TurnPart,
  TurnResult,
  TurnUsage,
} from "@company/shared";

type Part<Kind extends TurnPart["kind"]> = Extract<TurnPart, { kind: Kind }>;
export type Failure = Part<"failed" | "refused">;
export type JsonObject = MacCall["input"];

/** Whose tool it is decides how much of the input leaves this computer. */
interface ToolCall {
  callId: string;
  of: "runhall" | "harness";
  tool: string;
  input: JsonObject;
}
export type Step = Omit<Part<"step">, "kind" | "calls"> & { calls: Array<ToolCall> };

/** What a harness wants to do with a tool of its own. */
export interface Question {
  callId: string;
  /** All that makes this call the same as one that someone allowed. */
  input: object;
  /** Where it would run, and whether that is outside of the folder of the thread. */
  folder: string;
  isElsewhere: boolean;
  /** The state of the files that it changes. Null when it changes none. */
  stamp: () => Promise<string | null>;
}

/**
 * What a harness has of its turn. It says every word as it is. The turn masks, cuts and checks what
 * leaves this computer, so that no harness can forget to.
 */
export interface HarnessTurn {
  /** The program starts now, which can be long after the turn arrived. */
  begins: () => void;
  /** The whole text so far of the step that the model writes. */
  draft: (text: string) => void;
  /** Sends a step once it is complete. Waits for nothing, so that calls can run meanwhile. */
  step: (step: Step) => void;
  /**
   * What Runhall says to a call, whether the harness asks before or after that arrives. Codex never gets
   * a picture with it. Rejects when the turn is over.
   */
  result: (callId: string) => Promise<Omit<Extract<TurnResult, { picture: unknown }>, "callId">>;
  /**
   * Asks whether a call of its own may run now. Not when its files changed meanwhile, which Runhall
   * then knows already. Rejects as `result` does.
   */
  mayRun: (question: Question) => Promise<{ isAllowed: boolean; message: string }>;
  /** Says what became of a call of its own. */
  did: (did: Omit<Part<"did">, "kind">) => void;
  /**
   * Says that the plan or key does not work any more, while the answer under way and its calls still
   * end. The harness then asks its model nothing more, and fails with the same once they have. Only the
   * first one counts, and any other failure says nothing yet.
   */
  refused: (failure: HarnessFailure) => void;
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
  run: (begin: TurnBegin, turn: HarnessTurn) => Promise<void>;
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

/** How a turn ends that Runhall closes. It begins the next one from the history. */
export const closed = () => failed("retry", "Runhall has something new");
