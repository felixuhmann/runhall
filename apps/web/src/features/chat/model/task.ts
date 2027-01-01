import { isPlanPause } from "@company/shared";
import type { Task } from "@company/shared";

/**
 * What someone can do about a task in its row. `isRefused` when Continue was refused because of a
 * thread below, and `isOutOfReach` when this person cannot open the one that is paused.
 */
export function choicesFor(
  { state, reason }: Task,
  { isRefused, isOutOfReach }: { isRefused: boolean; isOutOfReach: boolean },
) {
  // Continue can work again next month, so this offers another model beside it.
  const usedUp = typeof reason === "object" && reason?.kind === "budget_used_up" ? reason : null;
  const canPick = usedUp !== null || isRefused;
  // The thread itself says what another try may cost, and how to go on without the device.
  const isPlan = reason !== "deleted" && isPlanPause(reason);
  /** In the thread itself instead of from here. */
  const goesOnThere = reason === "model_removed" || isPlan;
  const needsHelp = (goesOnThere || canPick) && isOutOfReach;
  return {
    /** The provider whose budget it has used. */
    usedUp: usedUp?.provider,
    isPlan,
    /** Another try can cost more than the plan, so the button does not say Continue. */
    triesAgain: isPlan && reason.because === "extra_usage",
    goesOnThere,
    needsHelp,
    mayContinue:
      state === "waiting" &&
      reason !== "deleted" &&
      reason !== "request" &&
      !(goesOnThere && needsHelp),
    mayPick: canPick && !needsHelp,
    mayStop: state === "working" || state === "waiting",
  };
}

/** Whether the paused thread is this one or below it. Every row above it repeats its reason and agent. */
export const leadsToPause = (row: Task, { waitingOn, reason }: Task) =>
  row.state === "waiting" &&
  row.waitingOn?.id === waitingOn?.id &&
  JSON.stringify(row.reason) === JSON.stringify(reason);
