import type { Blocked, Clash, KnownCustomer, ProblemCode } from "@company/shared";

/** An expected failure. The controllers turn its code into a response. */
export class Problem extends Error {
  override readonly name = "Problem";
  readonly code: ProblemCode;
  /** The agents that have a role, with `role_held`, or those at work, with `still_working`. */
  readonly agents: Array<string> | undefined;
  /**
   * The teammates who cannot open a thread, with `not_a_reader`, or the one who has nothing left this
   * week, with `weekly_budget_used_up`.
   */
  readonly people: Array<string> | undefined;
  /** The titles of the cards that wait for a person, with `request_open`. */
  readonly requests: Array<string> | undefined;
  /**
   * What is wrong with the folder or the source of a skill, with `skill_refused`, or with a routine, with
   * `routine_refused`.
   */
  readonly detail: string | undefined;
  /** The setting that has to change, with `routine_refused`. */
  readonly field: string | undefined;
  /** The one that has nothing left this month, with `budget_used_up`. */
  readonly provider: string | undefined;
  /** The thread below a task that needs another model to go on. */
  readonly blocked: Blocked | undefined;
  /** How often someone can still enter the code of a computer, with `wrong_code`. */
  readonly triesLeft: number | undefined;
  /** Who has the domain or the address, with `already_known`. */
  readonly known: KnownCustomer | undefined;
  /** The project and the deal that an issue cannot both have, with `two_customers`. */
  readonly clash: Clash | undefined;

  constructor(
    code: ProblemCode,
    options?: ErrorOptions & {
      agents?: Array<string>;
      people?: Array<string>;
      requests?: Array<string>;
      detail?: string;
      field?: string;
      provider?: string | undefined;
      blocked?: Blocked | undefined;
      triesLeft?: number;
      known?: KnownCustomer;
      clash?: Clash;
    },
  ) {
    super(code, options);
    this.code = code;
    this.agents = options?.agents;
    this.people = options?.people;
    this.requests = options?.requests;
    this.detail = options?.detail;
    this.field = options?.field;
    this.provider = options?.provider;
    this.blocked = options?.blocked;
    this.triesLeft = options?.triesLeft;
    this.known = options?.known;
    this.clash = options?.clash;
  }
}

export const isProblem = (error: unknown): error is Problem =>
  error instanceof Error && error.name === "Problem";
