import type { ProblemCode } from "@company/shared";

/** An expected failure. The controllers turn its code into a response. */
export class Problem extends Error {
  override readonly name = "Problem";
  readonly code: ProblemCode;

  constructor(code: ProblemCode, options?: ErrorOptions) {
    super(code, options);
    this.code = code;
  }
}

export const isProblem = (error: Error): error is Problem => error.name === "Problem";
