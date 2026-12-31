import { CONNECTION_LIMIT, FILE_SIZE_LIMIT, MODEL_LIMIT, describeClash } from "@company/shared";
import type {
  Budget,
  BudgetUsedUp,
  ComputerProblem,
  Conversation,
  Device,
  DraftProblem,
  ModelFailure,
  Page,
  PauseReason,
  Payer,
  HarnessName,
  PlanFailure,
  PlanPause,
  DeviceHarness,
  ProblemCode,
  ReadyHarness,
  Role,
  WakeProblem,
  Workspace,
} from "@company/shared";
import {
  agentsOf,
  clashIn,
  codeOf,
  detailOf,
  knownIn,
  peopleOf,
  providerOf,
  reasonOf,
  requestsOf,
  triesLeftIn,
} from "@/lib/api/call";

const usedUp = (reason: BudgetUsedUp) =>
  reason.kind === "budget_used_up"
    ? `${reason.provider} has used its budget for this month. The owner can raise it in Models.`
    : `${reason.person} has used their budget for this week. Ask the owner or an admin to raise it in Teammates. It starts again on Monday.`;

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

const mayHaveCost = ({ resetsAt }: PlanPause) =>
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

const problems: Record<Exclude<ProblemCode, BudgetUsedUp["kind"]>, string> = {
  invalid: "Something here is not valid. Check it and try again.",
  unauthenticated: "You are signed out. Sign in and try again.",
  forbidden: "Your role does not allow this. Ask the owner or an admin.",
  not_found: "This is no longer available.",
  already_member: "This person is already in the workspace.",
  owner_must_stay: "The owner cannot leave or be removed. Transfer ownership first.",
  seats_full: "Every seat is taken. Remove a teammate or revoke an invitation first.",
  role_exists: "Another role already has this name.",
  role_held: "An agent still has this role. Take the role from the agent first.",
  label_exists: "Another label already has this name.",
  not_a_reader: "Someone you wrote to cannot open this thread, so this was not sent.",
  request_open: "A request is still open in this thread. Answer it first.",
  already_running:
    "Its last run, or other work in the thread where it answers, is not over yet. Start it again after that.",
  nothing_left: "It has no run or no start left. Edit it to give it a new one.",
  still_working: "Agents still work in this thread. Settle it when they are done.",
  not_finished:
    "This thread is still working, waiting or paused. Share it once it is done or stopped.",
  page_loop: "A page cannot go below itself.",
  issue_loop: "This would link an issue back to itself.",
  customer_given: "This issue has the customer of its project or its deal.",
  two_customers: "The project and the deal belong to two customers, so an issue cannot be in both.",
  deal_closed: "Someone won or lost this deal. Reopen it to move it to another stage.",
  wrong_account: "This invitation is for a different email address.",
  mail_failed: "The email was not sent. Try again.",
  invite_only: "Only invited people can create an account here. Ask for an invitation.",
  already_registered: "This address already has an account. Sign in instead.",
  already_created:
    "An earlier try already created a workspace. You find it under Your workspaces. Create workspace now adds this one too.",
  already_known: "Another one already has this address.",
  stage_exists: "Another stage already has this name.",
  field_exists: "Another field already has this name.",
  choice_exists: "Another choice already has this name.",
  stage_in_use: "This stage has deals by now. Choose where they go.",
  company_in_trash: "Its company is in Trash. Restore the company first.",
  changed_elsewhere: "This changed in another tab or by someone else.",
  too_many_emails: "You sent a lot of emails in the last hour. Wait a while and try again.",
  key_required: "Enter the key again. The stored one works for its earlier address only.",
  connections_full: `This workspace has ${CONNECTION_LIMIT} model connections. Remove one first.`,
  models_full: `This connection has ${MODEL_LIMIT} models. Remove one first.`,
  no_model: "There is no default model yet. The owner of the workspace can choose one in Models.",
  model_removed: "This model is not offered now. Pick another one.",
  device_in_shared: "Devices work only in Only me threads.",
  server_unavailable:
    "Could not reach this MCP server or read its tools. Check the address or try again later.",
  sign_in_failed: "Could not sign in. Check your details and try again.",
  model_failed: "The model did not finish its answer. Try again.",
  skill_exists: "Another skill already has this name. Choose another name, or archive that one.",
  skill_gone: "A skill here is archived or no longer available to you.",
  skill_pinned: "This skill comes from GitHub. Make a copy to change it.",
  skill_refused: "This skill cannot be used.",
  file_unreadable: "This file cannot be read.",
  file_too_large: `A file can have up to ${FILE_SIZE_LIMIT / 1_000_000} MB.`,
  file_gone: "A file of this message is no longer there. Remove it and add it again.",
  computer_unavailable: "The computer did not answer. Try again.",
  already_recording:
    "Another recording on this computer waits for Done or Cancel. Try again in a few minutes.",
  recording_gone: "The computer has already forgotten this recording. Show the task again.",
  nothing_recorded:
    "Nothing was recorded, because you did nothing on a page. Show the task in the browser.",
  wrong_code: "This is not the code that the computer shows.",
  too_many_requests: "Too many attempts. Wait a minute and try again.",
};

export const wakeProblems: Record<WakeProblem, string> = {
  docker_away:
    "It did not wake up, because Docker does not answer on this server. Whoever runs the server can start it again.",
  docker_slow:
    "It did not wake up, because Docker took longer than two minutes to start it. Try again, or ask whoever runs this server to look at it.",
  no_image:
    "It did not wake up, because the image for computers is missing on this server. Whoever runs the server can build it.",
  too_many_awake:
    "It did not wake up, because as many computers are awake as this server allows. Try again when another one is asleep.",
  failed:
    "It did not wake up. Try again, or ask whoever runs this server to look at the log of the worker.",
};

/** The same for a command that an agent sent there. */
export const commandProblems: Record<ComputerProblem, string> = {
  ...wakeProblems,
  lost: "The files of this computer are gone, so it stays off. You can start it with an empty home folder in the settings of the agent, under Computer.",
};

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

const reasons = new Map<string, string>([
  ...Object.entries(problems),
  ["INVALID_EMAIL_OR_PASSWORD", "The email or password is wrong."],
  ["EMAIL_NOT_VERIFIED", "Confirm your email address first."],
]);

export function explain(error: unknown): string {
  const agents = agentsOf(error);
  if (codeOf(error) === "role_held" && agents.length > 0) {
    return `${formatNames(agents)} still ${agents.length === 1 ? "has" : "have"} this role. Open the settings of ${agents.length === 1 ? "this agent" : "these agents"} and take the role away first.`;
  }
  const known = knownIn(error);
  if (known) {
    const what = known.kind === "company" ? "domain" : "email address";
    return `${known.name}${known.isTrashed ? " is in Trash and" : ""} already has this ${what}.`;
  }
  const clash = clashIn(error);
  if (clash) {
    return describeClash(clash);
  }
  const people = peopleOf(error);
  if (codeOf(error) === "not_a_reader" && people.length > 0) {
    return `${formatNames(people)} cannot open this thread, so this was not sent. Write the whole name of someone who can, or leave out the @.`;
  }
  const [person] = people;
  if (codeOf(error) === "weekly_budget_used_up" && person !== undefined) {
    return usedUp({ kind: "weekly_budget_used_up", person });
  }
  const provider = providerOf(error);
  if (provider !== undefined) {
    return usedUp({ kind: "budget_used_up", provider });
  }
  const triesLeft = triesLeftIn(error);
  if (triesLeft !== undefined) {
    return `${problems.wrong_code} You have ${triesLeft} ${triesLeft === 1 ? "try" : "tries"} left.`;
  }
  const detail = ["skill_refused", "file_unreadable"].includes(codeOf(error) ?? "")
    ? detailOf(error)
    : undefined;
  if (detail) {
    return detail;
  }
  return (
    reasons.get(reasonOf(error) ?? "") ?? "That did not work. Check your connection and try again."
  );
}

/** Why a thread was not renamed, snoozed, settled, reopened or assigned. */
export function explainOrganize(error: unknown): string {
  const agents = agentsOf(error);
  const [person = "This person"] = peopleOf(error);
  switch (codeOf(error)) {
    case "still_working":
      return agents.length > 0
        ? `${formatNames(agents)} still ${agents.length === 1 ? "works" : "work"} in this thread. Settle it when that is done.`
        : explain(error);
    case "request_open": {
      const [first, ...more] = requestsOf(error);
      const others =
        more.length === 1 ? " and 1 more request" : ` and ${more.length} more requests`;
      return first === undefined
        ? explain(error)
        : `Waiting for your answer in “${first}”${more.length > 0 ? others : ""}.`;
    }
    case "not_a_reader":
      return `${person} can no longer open this thread, so its owners stay as they are.`;
    case "changed_elsewhere":
      return "Something happened in this thread since. Have a look at it first.";
    default:
      return explain(error);
  }
}

/** An invitation is saved before its email goes out, so a mail failure is only half a failure. */
export function explainInvite(error: unknown): string {
  return codeOf(error) === "mail_failed"
    ? "The invitation was saved, but the email was not sent. Send it again."
    : explain(error);
}

/** Why a thread was not shared. */
export function explainShare(error: unknown): string {
  switch (codeOf(error)) {
    case undefined:
      return "No answer came, so it may be shared already. Share it again to find out. That makes no second copy.";
    case "changed_elsewhere":
      return "Something here changed since you looked, such as a message, a page or who can read it. Look through it again.";
    case "file_gone":
      return "A chosen file is no longer there. Leave it out and share again.";
    default:
      return explain(error);
  }
}

/** Why a skill was not made. An earlier try can have worked, although its answer got lost. */
export const explainAdded = (error: unknown): string =>
  codeOf(error) === "already_created"
    ? "An earlier try already added a skill, before you changed this. You find it under Skills. Trying again adds this one too."
    : explain(error);

/** What went wrong with a draft that is still on screen. */
export function explainText(error: unknown, what: "page" | "issue"): string {
  switch (codeOf(error)) {
    case "not_found":
      return what === "page"
        ? "This page is no longer available to you. Copy your text before you leave."
        : "Someone moved this issue to Trash. Restore it to save your text, or copy it before you leave.";
    case "invalid":
      return "This was not saved. The text has characters that cannot be stored.";
    default:
      return explain(error);
  }
}

export function explainModel({ reason, status }: ModelFailure): string {
  switch (reason) {
    case "address_refused":
      return "Runhall does not connect to this address. Use a public one that starts with https://, or ask whoever runs this server to allow it.";
    case "unreachable":
      return "Nothing answered at this address.";
    case "key_refused":
      return "The endpoint refused the API key.";
    case "unknown_model":
      return "The endpoint does not offer this model. Check its name and the address.";
    case "no_tools":
      return "This model did not use the tool it was given. Agents need one that can.";
    case "no_answer":
      return "This model used a tool but did not answer with its result.";
    case "timed_out":
      return "This model took too long to answer.";
    case "endpoint_error":
      return status === 400
        ? "The endpoint refused this model with error 400. Check its name, and that it can use tools."
        : `The endpoint failed${status ? ` with error ${status}` : " while answering"}. Try again later.`;
  }
}

export const roleName: Record<Role, string> = { owner: "Owner", admin: "Admin", member: "Member" };

export const roleAccess: Record<Role, string> = {
  owner: "Manages people and settings, and can transfer ownership.",
  admin: "Manages people and settings.",
  member: "Works in this workspace. Cannot change people or settings.",
};

export const platformName: Record<Device["platform"], string> = { macos: "macOS", linux: "Linux" };
/** The computer of the person who reads this. */
export const ownComputer: Record<Device["platform"], string> = {
  macos: "your Mac",
  linux: "your Linux computer",
};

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
const payers: Record<Payer, string> = {
  plan: "your plan",
  api_key: "your own API key",
  cloud: "your own cloud account",
};
export const payerText = (harness: HarnessName, pays: Payer) =>
  harness === "codex" ? "Using ChatGPT plan" : `Uses ${payers[pays]}`;
/** Why a coding tool that is ready has no models. Its computer asks again with each report. */
const noModels = (harness: HarnessName) =>
  `${harness === "codex" ? "OpenAI did not say which models your plan has. It may be busy, or not take your plan here." : "It did not say which models it has."} Runhall asks again within 10 minutes.`;
/** Stands above the models of a coding tool: who pays, or why there are none. */
export const offerText = ({ harness, pays, models }: ReadyHarness) =>
  models.length > 0 ? payerText(harness, pays) : noModels(harness);
/** How to get its newest version. */
const updates: Record<HarnessName, string> = {
  claude: "Run claude update there.",
  codex: "Run codex update there.",
  scripted: "Update it there.",
};

/** What a coding tool on a device can do now, or what is missing. */
export function harnessText(it: DeviceHarness): string {
  const name = harnessNameOf(it.harness);
  switch (it.state) {
    case "ready":
      if (it.models.length === 0) {
        return `${name} · ${noModels(it.harness)}`;
      }
      return it.harness === "codex"
        ? `${name} · ${payerText(it.harness, it.pays)}`
        : `${name} · ${it.plan ? `${it.plan} plan` : payers[it.pays]}`;
    case "missing":
      return `${name} · not installed`;
    case "outdated":
      return `${name} · version ${it.version} is too old. ${updates[it.harness]} It needs ${it.needs}.`;
    case "signed_out":
      return it.harness === "codex"
        ? `${name} · not signed in. Run this there and sign in with ChatGPT.`
        : `${name} · not signed in. Run claude there and sign in.`;
  }
}

const sizes = ["byte", "kilobyte", "megabyte", "gigabyte", "terabyte"].map(
  (unit) =>
    new Intl.NumberFormat("en", {
      style: "unit",
      unit,
      // Only this one gets a plural: 5 bytes, 1.2 MB.
      unitDisplay: unit === "byte" ? "long" : "short",
      maximumFractionDigits: 1,
    }),
);
/** Such as 1.2 MB, with 1,000 bytes in a kilobyte like the file managers of most computers. */
export function formatSize(bytes: number): string {
  const step = Math.min(sizes.length - 1, Math.floor(Math.log10(Math.max(1, bytes)) / 3));
  return sizes[step]?.format(bytes / 1000 ** step) ?? "";
}

const when = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" });

export function formatInstant(instant: string): string {
  return when.format(new Date(instant));
}

const reset = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  timeZoneName: "short",
});
/** Such as “29 Dec at 14:00 CET”. The time zone stands there, because plans reset in another one. */
const formatReset = (instant: string) => reset.format(new Date(instant)).replace(", ", " at ");

const time = new Intl.DateTimeFormat("en", { timeStyle: "short" });
export const formatTime = (instant: string) => time.format(new Date(instant));

/** Such as 1:23, in minutes and seconds. */
export function formatClock(milliseconds: number): string {
  const seconds = Math.floor(milliseconds / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

const nearDays = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
const farDay = new Intl.DateTimeFormat("en-GB", {
  weekday: "short",
  day: "numeric",
  month: "short",
});
const dayTime = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" });
const dateOf = (at: Date) => Date.UTC(at.getFullYear(), at.getMonth(), at.getDate());

/** Within a sentence, such as “today, 08:30” or “Fri 1 Jan, 16:00”. */
export function formatDayWithin(instant: string, now = new Date()): string {
  const at = new Date(instant);
  const ahead = (dateOf(at) - dateOf(now)) / DAY;
  const day =
    Math.abs(ahead) <= 1 ? nearDays.format(ahead, "day") : farDay.format(at).replace(",", "");
  return `${day}, ${dayTime.format(at)}`;
}

/** Such as “Today, 08:30” or “Fri 1 Jan, 16:00”. */
export function formatDay(instant: string, now?: Date): string {
  const day = formatDayWithin(instant, now);
  return `${day.slice(0, 1).toUpperCase()}${day.slice(1)}`;
}

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const units = [
  ["year", 365 * DAY],
  ["month", 30 * DAY],
  ["week", 7 * DAY],
  ["day", DAY],
  ["hour", 60 * MINUTE],
  ["minute", MINUTE],
] as const;
const ago = new Intl.RelativeTimeFormat("en");

export function formatAgo(instant: string, now = Date.now()): string {
  const passed = now - Date.parse(instant);
  const [unit, length] = units.find(([, size]) => passed >= size) ?? [];
  return unit ? ago.format(-Math.floor(passed / length), unit) : "just now";
}

/** The same in one short word, such as `now`, `5m`, `3h` or `2d`. */
export function formatAge(instant: string, now: number): string {
  const passed = now - Date.parse(instant);
  if (passed < MINUTE) {
    return "now";
  }
  const [length, unit] =
    passed < 60 * MINUTE ? [MINUTE, "m"] : passed < DAY ? [60 * MINUTE, "h"] : [DAY, "d"];
  return `${Math.floor(passed / length)}${unit}`;
}

const dollars = new Intl.NumberFormat("en", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 6,
});

export const formatAmount = (unit: Budget["unit"], amount: number) =>
  unit === "usd" ? dollars.format(amount) : `${amount.toLocaleString("en")} tokens`;

export function describeUsed({
  usd,
  tokens,
  isAtLeast,
}: NonNullable<Conversation["run"]["used"]>): string | null {
  if (tokens === 0 && !usd) {
    return isAtLeast ? "The model did not report what this used." : null;
  }
  const amount = usd === null ? formatAmount("tokens", tokens) : formatAmount("usd", usd);
  return `Used ${isAtLeast ? "at least " : ""}${amount}.`;
}

const list = new Intl.ListFormat("en");
export const formatNames = (names: Iterable<string>) => list.format(names);

/** Who can read a page. The workspace owner always can, whether or not they were chosen. */
export function describeReaders(
  access: Page["access"],
  { name, owner }: Pick<Workspace, "name" | "owner">,
): string {
  if (access.kind === "everyone") {
    return `Everyone at ${name}`;
  }
  const readers = new Map([...access.readers, owner].map((reader) => [reader.userId, reader.name]));
  return `Only ${formatNames([...access.roles.map((role) => role.name), ...readers.values()])}`;
}
