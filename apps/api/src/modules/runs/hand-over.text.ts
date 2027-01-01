import type { Held } from "./hand-over.rules.ts";

export const PLAN_OUT =
  "Nothing was handed over, because the plan or key of the person stopped working. Hand it over again if it is still needed.";

export const notUsable = (title: string, agentId: string) =>
  `Could not hand over "${title}" to agent ${agentId}. You cannot use that agent.`;

const held: Record<Held, string> = {
  too_many_hand_offs:
    " Paused before starting because eight hand-offs have already run. A person can choose Continue.",
  model_removed:
    " Paused before starting because there is no model for it. A person needs to choose one.",
};

export const handedOver = (
  { title, taskId }: { title: string; taskId: string },
  agent: string,
  reason: Held | null,
) => `Handed over "${title}" to ${agent} (task ${taskId}).${reason ? held[reason] : ""}`;

export const nextAfter = (accepted: number) =>
  accepted
    ? "Runhall will bring you the results. Do not send these tasks again. Say what you handed over and end your answer."
    : "Nothing was handed over. Do what you can yourself and explain what you could not do.";
