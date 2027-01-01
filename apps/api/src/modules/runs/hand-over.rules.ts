import type { PauseReason } from "@company/shared";
import { HAND_OFFS } from "./limits.rules.ts";

/** Why a run that an agent begins waits for a person before it starts. */
export type Held = Extract<PauseReason, "too_many_hand_offs" | "model_removed">;

export function heldBy(handOffs: number, hasModel: boolean): Held | null {
  if (handOffs > HAND_OFFS) {
    return "too_many_hand_offs";
  }
  return hasModel ? null : "model_removed";
}
