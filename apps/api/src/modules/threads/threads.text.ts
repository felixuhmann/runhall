import type { RunStatus } from "@company/shared";
import type { Held } from "../runs/hand-over.rules.ts";
import { HAND_OFFS } from "../runs/limits.rules.ts";

export const NO_THREAD = "There is no thread with this ID.";

/** Stands beside what was copied, so that no agent takes it for something said there. */
export const COPIED = "Copied from a private thread. It was not said here.";

/** Why a run that an agent begins has to wait for a person. */
export const HELD: Record<Held, string> = {
  too_many_hand_offs: `agents have handed work on ${HAND_OFFS} times in a row without a person`,
  model_removed: "its model was removed",
};

export const PLAN_OUT =
  "Nothing was started, because the plan or key of the person stopped working. Try again later if it is still needed.";

/** What became of a message to an agent whose run is still open. */
export function toldOpen(name: string, status: RunStatus, handOffs: number) {
  if (status === "paused") {
    return `Sent. The thread is paused, and ${name} reads this when a person continues it. Do not send it again.`;
  }
  return handOffs > HAND_OFFS
    ? `Sent. ${name} is next, but ${HELD.too_many_hand_offs}. The thread pauses until a person continues it. Do not send it again.`
    : `Sent. ${name} is working and reads this next. Do not send it again.`;
}

/** What became of one that began a run. */
export const toldIdle = (name: string, reason: Held | null) =>
  reason
    ? `Sent. ${name} is next, but ${HELD[reason]}. The thread is paused until a person continues it. Do not send it again.`
    : `Sent. ${name} was idle and starts now. Do not send it again.`;
