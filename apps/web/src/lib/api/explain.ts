import { CONNECTION_LIMIT, FILE_SIZE_LIMIT, MODEL_LIMIT, describeClash } from "@company/shared";
import type { BudgetUsedUp, ProblemCode } from "@company/shared";
import { formatNames } from "@/lib/format/names";
import {
  agentsOf,
  clashIn,
  codeOf,
  detailOf,
  knownIn,
  peopleOf,
  providerOf,
  reasonOf,
  triesLeftIn,
} from "./refusal.ts";

export const usedUp = (reason: BudgetUsedUp) =>
  reason.kind === "budget_used_up"
    ? `${reason.provider} has used its budget for this month. The owner can raise it in Models.`
    : `${reason.person} has used their budget for this week. Ask the owner or an admin to raise it in Teammates. It starts again on Monday.`;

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
  routine_refused: "This routine cannot be saved so.",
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
  computer_unavailable: "The computer or a page on it did not answer. Try again.",
  already_recording:
    "Another recording on this computer waits for Done or Cancel. Try again in a few minutes.",
  recording_gone: "The computer has already forgotten this recording. Show the task again.",
  nothing_recorded:
    "Nothing was recorded, because you did nothing on a page. Show the task in the browser.",
  wrong_code: "This is not the code that the computer shows.",
  too_many_requests: "Too many attempts. Wait a minute and try again.",
};

const reasons = new Map<string, string>([
  ...Object.entries(problems),
  ["INVALID_EMAIL_OR_PASSWORD", "The email or password is wrong."],
  ["EMAIL_NOT_VERIFIED", "Confirm your email address first."],
]);

/** Whose budget is used up, when that is why the server refused. */
function budgetIn(error: unknown): BudgetUsedUp | undefined {
  const [person] = peopleOf(error);
  if (codeOf(error) === "weekly_budget_used_up" && person !== undefined) {
    return { kind: "weekly_budget_used_up", person };
  }
  const provider = providerOf(error);
  return provider === undefined ? undefined : { kind: "budget_used_up", provider };
}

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
  const budget = budgetIn(error);
  if (budget) {
    return usedUp(budget);
  }
  const triesLeft = triesLeftIn(error);
  if (triesLeft !== undefined) {
    return `${problems.wrong_code} You have ${triesLeft} ${triesLeft === 1 ? "try" : "tries"} left.`;
  }
  const detail = ["skill_refused", "file_unreadable", "routine_refused"].includes(
    codeOf(error) ?? "",
  )
    ? detailOf(error)
    : undefined;
  if (detail) {
    return detail;
  }
  return (
    reasons.get(reasonOf(error) ?? "") ?? "That did not work. Check your connection and try again."
  );
}
