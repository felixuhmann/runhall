import type { ProblemReason } from "./contract.ts";

/** An expected failure. Its message goes to the model. */
export class Problem extends Error {
  override readonly name = "Problem";
  readonly reason: ProblemReason;

  constructor(reason: ProblemReason, message: string) {
    super(message);
    this.reason = reason;
  }
}

export const isProblem = (error: unknown): error is Problem =>
  error instanceof Error && error.name === "Problem";
