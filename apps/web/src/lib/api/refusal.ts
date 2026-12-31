import { problem } from "@company/shared";
import type { Blocked, Clash, KnownCustomer, ProblemCode } from "@company/shared";
import { z } from "zod";

/**
 * A request the server turned down. `error` is the contract's code or Better Auth's. `agents` names
 * the agents that keep a role from being deleted, and `people` the teammates who cannot open the
 * thread of words for them, or the one who has used their budget. `requests` has the titles of the
 * cards that keep a thread from settling. `detail` says what is wrong with a skill or a routine, `field`
 * which setting of the routine has to change, and `provider` whose budget is used up. `blocked` is the thread below a task that needs another model, and
 * `triesLeft` how often a wrong code can still be entered. `known` is who has a domain or an address,
 * and `clash` the project and the deal of two customers.
 */
export class Refusal extends Error {
  readonly error: string;
  readonly agents: Array<string>;
  readonly people: Array<string>;
  readonly requests: Array<string>;
  readonly detail: string | undefined;
  readonly field: string | undefined;
  readonly provider: string | undefined;
  readonly blocked: Blocked | undefined;
  readonly triesLeft: number | undefined;
  readonly known: KnownCustomer | undefined;
  readonly clash: Clash | undefined;

  constructor(
    error: string,
    {
      agents = [],
      people = [],
      requests = [],
      detail,
      field,
      provider,
      blocked,
      triesLeft,
      known,
      clash,
    }: Named = {},
  ) {
    super(error);
    this.error = error;
    this.agents = agents;
    this.people = people;
    this.requests = requests;
    this.detail = detail;
    this.field = field;
    this.provider = provider;
    this.blocked = blocked;
    this.triesLeft = triesLeft;
    this.known = known;
    this.clash = clash;
  }
}

export interface Named {
  agents?: Array<string> | undefined;
  people?: Array<string> | undefined;
  requests?: Array<string> | undefined;
  detail?: string | undefined;
  field?: string | undefined;
  provider?: string | undefined;
  blocked?: Blocked | undefined;
  triesLeft?: number | undefined;
  known?: KnownCustomer | undefined;
  clash?: Clash | undefined;
}

const refusal = z.object({ error: z.string() });

/** The agents that keep a role from being deleted, when that is why the server refused. */
export function agentsOf(error: unknown): Array<string> {
  return refusal.extend({ agents: z.array(z.string()) }).safeParse(error).data?.agents ?? [];
}

/** The teammates who cannot open a thread, or the one who has used their budget. */
export function peopleOf(error: unknown): Array<string> {
  return refusal.extend({ people: z.array(z.string()) }).safeParse(error).data?.people ?? [];
}

/** The cards that wait for a person, when that is why a thread was not settled. */
export function requestsOf(error: unknown): Array<string> {
  return refusal.extend({ requests: z.array(z.string()) }).safeParse(error).data?.requests ?? [];
}

/** What is wrong with a skill, its source or a routine, in the words of the server. */
export function detailOf(error: unknown): string | undefined {
  return refusal.extend({ detail: z.string() }).safeParse(error).data?.detail;
}

/** The setting of a routine that has to change, when that is why the server refused. */
export function fieldOf(error: unknown): string | undefined {
  return problem.safeParse(error).data?.field;
}

/** The provider that has used its budget, when that is why the server refused. */
export function providerOf(error: unknown): string | undefined {
  return refusal.extend({ provider: z.string() }).safeParse(error).data?.provider;
}

/** The thread below a task that needs another model, when that is why Continue was refused. */
export function blockedIn(error: unknown): Blocked | undefined {
  return problem.safeParse(error).data?.blocked;
}

/** How often the code of a computer can still be entered, when a wrong one was refused. */
export function triesLeftIn(error: unknown): number | undefined {
  return problem.safeParse(error).data?.triesLeft;
}

/** Who already has the domain or the address, when that is why the server refused. */
export function knownIn(error: unknown): KnownCustomer | undefined {
  return problem.safeParse(error).data?.known;
}

/** The project and the deal that an issue cannot both have, when that is why the server refused. */
export function clashIn(error: unknown): Clash | undefined {
  return problem.safeParse(error).data?.clash;
}

export function reasonOf(error: unknown): string | undefined {
  return refusal.safeParse(error).data?.error;
}

/** The contract's code for a failure, or undefined when the server gave no such answer. */
export function codeOf(error: unknown): ProblemCode | undefined {
  return problem.safeParse(error).data?.error;
}

/** Whether the request got no answer at all, so nobody knows if it arrived. That is how `fetch` fails. */
export const isUnanswered = (error: unknown) => error instanceof TypeError;
