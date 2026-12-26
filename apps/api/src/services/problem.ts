import type { ProblemCode } from "@company/shared";

/** An expected failure. The controllers turn its code into a response. */
export class Problem extends Error {
  override readonly name = "Problem";
  readonly code: ProblemCode;
  /** The agents that have a role, with `role_held`. */
  readonly agents: Array<string> | undefined;
  /** The teammates who cannot open the thread of a note for them, with `not_a_reader`. */
  readonly people: Array<string> | undefined;

  constructor(
    code: ProblemCode,
    options?: ErrorOptions & { agents?: Array<string>; people?: Array<string> },
  ) {
    super(code, options);
    this.code = code;
    this.agents = options?.agents;
    this.people = options?.people;
  }
}

export const isProblem = (error: unknown): error is Problem =>
  error instanceof Error && error.name === "Problem";
