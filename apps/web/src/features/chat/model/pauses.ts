import type {
  DraftProblem,
  PauseReason,
  HarnessName,
  PlanFailure,
  PlanPause,
} from "@company/shared";
import { usedUp } from "@/lib/api/explain";

const pauses: Record<Extract<PauseReason, string>, string> = {
  model_failed: "The model did not finish its answer.",
  model_removed:
    "The model of this thread was removed, or its device was disconnected. Pick another one to go on.",
  too_many_hand_offs:
    "Agents handed work over 8 times in a row. Continue to let this agent take the next turn.",
  too_many_steps: "This took 500 steps. The answer covers what it found until then.",
  worker_lost: "This failed several times at the same step.",
  repeated_call: "It did the same thing 20 times in a row.",
  too_long: "This got too long for the model, even with a summary.",
  device_lost: "The connection to the computer kept breaking during the work.",
};

export const mayHaveCost = ({ resetsAt }: PlanPause) =>
  `The last request may have cost money. Turn extra usage off or wait until your plan resets${
    resetsAt ? ` on ${formatReset(resetsAt)}` : ""
  }.`;
/** Why the coding tool on the device of a thread cannot go on. */
type PlanFailures = Record<PlanFailure, (pause: PlanPause & { again: string }) => string>;
const planFailures: PlanFailures = {
  signed_out: ({ harness, device, again }) =>
    `${harnessWords[harness].tool} is signed out on ${device}. Sign in there, then press ${again}.`,
  limit: ({ harness, resetsAt, again }) => {
    const { name } = harnessWords[harness];
    return resetsAt
      ? `Your ${name} plan is used up. It resets on ${formatReset(resetsAt)}. Press ${again} then.`
      : `Your ${name} plan or credit is used up. ${name} did not say when it resets. Press ${again} then.`;
  },
  extra_usage: (pause) =>
    `${mayHaveCost(pause)} Try again or a new message goes on with this thread and all its tasks, and that can cost money too.`,
  third_party: ({ harness }) =>
    `${harnessWords[harness].maker} says third-party apps now draw from your extra usage. Runhall stopped here.`,
};
/** OpenAI says less: neither when a plan resets, nor whether it is used up or the sign-in is gone. */
const chatGptFailures: PlanFailures = {
  ...planFailures,
  signed_out: ({ device, again }) =>
    `ChatGPT did not accept the sign-in of Codex on ${device}. You may be signed out there, or Runhall may not use your plan any more. Sign in there with the command in Your devices, then press ${again}.`,
  limit: ({ again }) =>
    `ChatGPT takes no more requests from Runhall for now. Your plan may be used up, or there were too many at once. Look at Manage usage, then press ${again}.`,
  third_party: () =>
    "ChatGPT doesn’t allow this account to use its plan here. Runhall stopped here.",
};
/** Whether ChatGPT's own page about usage may show why a thread does not go on. */
export const isAboutUsage = (reason: PauseReason | DraftProblem | null) =>
  reason !== null &&
  typeof reason === "object" &&
  reason.kind === "plan_failed" &&
  reason.harness === "codex";

/** `again` is the button that goes on. */
export function pauseText(reason: PauseReason, again = "Continue"): string {
  if (typeof reason === "string") {
    return pauses[reason];
  }
  return reason.kind === "plan_failed"
    ? harnessWords[reason.harness].failures[reason.because]({ ...reason, again })
    : usedUp(reason);
}

/** What people call a coding tool with its plan, the tool itself, the plan, who makes it, and why it cannot go on. */
const harnessWords: Record<
  HarnessName,
  { name: string; tool: string; plan: string; maker: string; failures: PlanFailures }
> = {
  claude: {
    name: "Claude",
    tool: "Claude Code",
    plan: "Claude",
    maker: "Anthropic",
    failures: planFailures,
  },
  codex: {
    name: "Codex",
    tool: "Codex",
    plan: "ChatGPT",
    maker: "OpenAI",
    failures: chatGptFailures,
  },
  scripted: {
    name: "Scripted",
    tool: "Scripted",
    plan: "Scripted",
    maker: "Scripted",
    failures: planFailures,
  },
};
export const harnessNameOf = (harness: HarnessName) => harnessWords[harness].name;
export const toolNameOf = (harness: HarnessName) => harnessWords[harness].tool;
export const planNameOf = (harness: HarnessName) => harnessWords[harness].plan;

const reset = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  timeZoneName: "short",
});
/** Such as “29 Dec at 14:00 CET”. The time zone stands there, because plans reset in another one. */
const formatReset = (instant: string) => reset.format(new Date(instant)).replace(", ", " at ");
