import { happenedInWords, isPlanPause, isUnderWay, newsInWords } from "@company/shared";
import type { Conversation, Run } from "@company/shared";
import type { RunBegan } from "@/features/routines/model/routines";
import { formatDayAndTime } from "@/lib/format/time";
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

/** The device without which the work does not go on. */
export const awaitedDevice = ({ run, device }: Conversation) =>
  (run.waitsForDevice ? device : null) ?? undefined;

/** What goes on in a thread. Undefined while nothing does. */
export function workIn(conversation: Conversation): string | undefined {
  const { run, tasks } = conversation;
  const device = awaitedDevice(conversation);
  if (device) {
    return `Waiting for ${device}. Work continues automatically when it’s back.`;
  }
  if (isUnderWay(run.status)) {
    return activityOf(run);
  }
  return tasks.some(({ open }) => open) ? "Waiting for tasks" : undefined;
}

/** What a screen reader hears once the work on a question has ended. */
export function endingOf(latest: Turn | undefined, isWaiting: boolean): string | undefined {
  const interruption = latest && interruptionOf(latest);
  if (interruption) {
    return `${interruption.title}. ${interruption.text}`;
  }
  if (latest?.question === undefined) {
    return undefined;
  }
  return isWaiting ? "A request is waiting for you." : "The answer is ready.";
}

/** What stands in the empty message box. */
export function placeholderOf(conversation: Conversation): string {
  const { run, agent, shared } = conversation;
  if (awaitedDevice(conversation)) {
    return "Add something for when it continues";
  }
  if (isUnderWay(run.status)) {
    return `Add something while ${agent.name} works`;
  }
  if (run.status === "paused") {
    return "Add a message to continue with";
  }
  return shared
    ? `Write to ${agent.name}, or use @ for an agent or teammate`
    : `Write to ${agent.name}`;
}

export function connectedActivity({ title, progress }: { title: string; progress: number | null }) {
  return "Waiting for " + title + (progress === null ? "" : " · Progress " + progress);
}

function startOf({ startedBy, happened, news, lateAt }: RunBegan): string {
  if (startedBy === "hand") {
    return "by hand";
  }
  if (lateAt) {
    return `late · ${formatDayAndTime(lateAt)}`;
  }
  if (happened) {
    return "when";
  }
  return news ? "because" : "by itself";
}

/** What a run of a routine began with, such as “Started late · 1 May 2026, 08:30 · the issue …”. */
export const howItBegan = (began: RunBegan): string =>
  [
    `${began.isBack ? "Came back" : "Started"} ${startOf(began)}`,
    began.happened && `${began.lateAt ? " ·" : ""} ${happenedInWords(began.happened)}`,
    began.news && ` ${newsInWords(began.news)}`,
  ]
    .filter(Boolean)
    .join("");
