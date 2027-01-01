import { isPlanPause } from "@company/shared";
import type { Run } from "@company/shared";
import { nameOfLookup } from "./lookup-text.ts";
import { pauseText } from "./pauses.ts";
import type { Turn } from "./turns.ts";
import { shortCommand } from "./work-text.ts";

function pauseOf({ run, entries }: Pick<Turn, "run" | "entries">): string | null {
  const { reason } = run;
  if (reason === null) {
    return null;
  }
  const text = pauseText(reason);
  if (typeof reason === "object" && reason.kind === "budget_used_up") {
    return `${text} If another provider is available, you can pick one of its models.`;
  }
  if (reason !== "repeated_call") {
    return text;
  }
  const last = entries.findLast((entry) => entry.kind === "step");
  return [text, ...(last?.lookups ?? []).map((it) => `${nameOfLookup(it)}.`)].join(" ");
}

/** How a question ended when it did not end with an answer. */
export function interruptionOf(turn: Turn): { title: string; text: string } | null {
  const { run, entries, partial, isLeft } = turn;
  if (isLeft || (run.status !== "stopped" && !run.reason)) {
    return null;
  }
  const kept =
    entries.some(({ kind }) => kind !== "results" && kind !== "company") || partial
      ? "What it found so far stays here."
      : null;
  return {
    title: run.reason ? "Paused" : "Stopped",
    text: [pauseOf(turn), kept].filter(Boolean).join(" "),
  };
}

/** Whether another try can cost the person money beyond their plan. */
export const mayCostAgain = ({ reason }: Run) =>
  isPlanPause(reason) && reason.because === "extra_usage";

/** What happens right now, in words that change only when it does. */
export function activityOf({ status, draft }: Run): string {
  if (status === "queued") {
    return "Waiting to start";
  }
  if (draft?.doing && typeof draft.doing === "object") {
    return connectedActivity(draft.doing);
  }
  if (draft?.doing) {
    return draft.doing === "retrying"
      ? "The model is not answering. Trying again"
      : "Summarizing earlier steps";
  }
  if (draft?.command) {
    return draft.command.isWaiting
      ? "Waiting until another computer is asleep"
      : `Running ${shortCommand(draft.command.command)}`;
  }
  const current = draft?.lookups.at(-1);
  if (
    current &&
    (("found" in current && current.found === null) || ("isDone" in current && !current.isDone))
  ) {
    return nameOfLookup(current);
  }
  return draft?.text && !current ? "Writing the answer" : "Thinking";
}

export function connectedActivity({ title, progress }: { title: string; progress: number | null }) {
  return "Waiting for " + title + (progress === null ? "" : " · Progress " + progress);
}
