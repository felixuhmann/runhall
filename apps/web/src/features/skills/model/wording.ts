import type { DraftProblem } from "@company/shared";
import { mayHaveCost, pauseText } from "@/features/chat/model/pauses";
import { explain } from "@/lib/api/explain";
import { codeOf } from "@/lib/api/refusal";

const draftProblems: Record<Extract<DraftProblem, string>, string> = {
  model_removed:
    "The model of this thread was removed, or its device was disconnected. Pick another one in the thread and send a message, then try again.",
  device_away: "Your computer did not answer. Turn it on or wake it, then try again.",
  model_failed: "The model did not write a draft. Try again.",
  too_long: "This recording is too long for the model of the thread. Show the task in fewer steps.",
};
export function explainDraft(problem: DraftProblem): string {
  if (typeof problem === "string") {
    return draftProblems[problem];
  }
  return problem.kind === "plan_failed" && problem.because === "extra_usage"
    ? `${mayHaveCost(problem)} Try again writes only this draft, and that can cost money too. It also counts as your yes for the thread and its tasks, but what is paused there stays paused.`
    : pauseText(problem, "Try again");
}

/** Why a skill was not made. An earlier try can have worked, although its answer got lost. */
export const explainAdded = (error: unknown): string =>
  codeOf(error) === "already_created"
    ? "An earlier try already added a skill, before you changed this. You find it under Skills. Trying again adds this one too."
    : explain(error);
