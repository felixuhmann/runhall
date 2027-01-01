import type { PauseReason } from "@company/shared";
import { asLearned, repeatsOf, waitingIn } from "./history.rules.ts";
import { CLAIM_LIMIT, HAND_OFFS, REPEATS } from "./limits.rules.ts";
import type { Saved } from "./runs.schemas.ts";
import { isStep } from "./runs.schemas.ts";

export const stepsSinceContinue = (own: Array<Saved>) =>
  own
    .slice(own.findLastIndex(({ event }) => event.kind === "continued") + 1)
    .filter(({ event }) => event.kind === "step").length;

/** Reports of tasks do not count, because they end a hand-off instead of adding one. */
const hasNewsFromAgent = (own: Array<Saved>) =>
  own
    .slice(own.findLastIndex(({ event }) => event.kind === "continued") + 1)
    .some(
      ({ event }) =>
        (event.kind === "message" || event.kind === "decided") && event.content.for !== null,
    );

/** Why a run must not go on, given its own events and the number of the claim that has it. */
export function reasonToPause(
  own: Array<Saved>,
  { claim: current, handOffs }: { claim: number; handOffs: number },
  stepLimit: number,
): PauseReason | null {
  if (handOffs > HAND_OFFS && hasNewsFromAgent(own)) {
    return "too_many_hand_offs";
  }
  if (stepsSinceContinue(own) >= stepLimit) {
    return "too_many_steps";
  }
  if (repeatsOf(asLearned(own)) >= REPEATS.pause) {
    return "repeated_call";
  }
  const at = own.findLastIndex(({ event }) => "claim" in event.content);
  const last = own[at]?.event.content;
  const waits = own
    .slice(at + 1)
    .flatMap(({ event }) => (event.kind === "waited" ? [event.content] : []));
  // Nothing was lost where the device was away before it began.
  const lost =
    current -
    (last && "claim" in last ? last.claim : 0) -
    waits.filter(({ hasStarted }) => !hasStarted).length;
  if (lost <= CLAIM_LIMIT) {
    return null;
  }
  return waits.at(-1)?.hasStarted ? "device_lost" : "worker_lost";
}

/** Whether a call of the last step has a card that is still open. */
export function isWaitingForPerson(own: Array<Saved>): boolean {
  const last = own.findLast(isStep);
  return last !== undefined && waitingIn(own, new Set([last.position]), Infinity).length > 0;
}
