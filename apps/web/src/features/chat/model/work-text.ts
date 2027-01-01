import type {
  ComputerProblem,
  Conversation,
  Change,
  CommandOutcome,
  Lookup,
  ProjectKind,
  ReaderNames,
} from "@company/shared";
import { wakeProblems } from "@/features/computers/model/wording";
import { manyCustomers } from "@/features/customers/model/names";
import { ownComputer } from "@/features/devices/model/wording";
import { formatNames } from "@/lib/format/names";
import { formatAmount } from "@/lib/format/numbers";
import { COMMAND_LENGTH } from "./work.ts";

/** The same for a command that an agent sent there. */
const commandProblems: Record<ComputerProblem, string> = {
  ...wakeProblems,
  lost: "The files of this computer are gone, so it stays off. You can start it with an empty home folder in the settings of the agent, under Computer.",
};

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

export function shortCommand(command: string): string {
  const whole = command.trim();
  const short = Array.from(whole.split("\n")[0] ?? "")
    .slice(0, COMMAND_LENGTH)
    .join("")
    .trimEnd();
  return short === whole ? short : short + "…";
}

/** `outcome` is undefined until the computer has said how the command stands. */
export function commandName(command: string, outcome: CommandOutcome | undefined): string {
  const short = shortCommand(command);
  switch (outcome?.kind) {
    case undefined:
      return `Started ${short}`;
    case "running":
      return `Running ${short}`;
    case "ended":
      return outcome.exitCode === 0
        ? `Ran ${short}`
        : `Ran ${short} · Failed with exit code ${outcome.exitCode}`;
    case "stopped":
      return `Ran ${short} · ${stops[outcome.because]}`;
    case "not_run":
      return `Did not run ${short}`;
    case "unknown":
      return `Sent ${short} · What came of it is unknown`;
  }
}
const stops = {
  asked: "Stopped",
  too_much_output: "Stopped, because it wrote too much",
  too_long: "Stopped, because it took too long",
  disk_full: "Stopped, because the disk is full",
};

/** Why the computer did not run a command, or cannot say what it did. */
export const troubleOf = (outcome: CommandOutcome): string | null =>
  "problem" in outcome && outcome.problem ? commandProblems[outcome.problem] : null;

/** `person` is whom a note is about, and null for the one who reads this. */
export function changeName(change: Change, person: string | null, workspace: string): string {
  if (change.kind === "picture") {
    return "Looked at " + change.file.name;
  }
  if (change.kind === "browser") {
    return change.title;
  }
  if (change.kind === "connected") {
    const label = {
      success: "Completed",
      failed: "Server error",
      blocked: "Not sent",
      unknown: "Result unknown",
    };
    return change.title + " · " + label[change.status];
  }
  if (change.kind === "note") {
    const about = `its note about ${person ?? "you"}`;
    return change.isSaved ? `Updated ${about}` : `Did not change ${about}`;
  }
  if (
    change.kind === "organized" ||
    change.kind === "issue" ||
    change.kind === "project" ||
    change.kind === "customer" ||
    change.kind === "salesSettings" ||
    change.kind === "salesImport" ||
    change.kind === "label" ||
    change.kind === "trash" ||
    change.kind === "routine" ||
    change.kind === "suggestion"
  ) {
    return change.text;
  }
  if (change.kind === "thread") {
    const { isNew, thread } = change;
    return thread
      ? `${isNew ? "Started" : "Wrote to"} “${thread.title}”`
      : `Could not ${isNew ? "start" : "write to"} a thread`;
  }
  if (change.kind === "command") {
    return commandName(change.command, change.outcome);
  }
  if (change.kind === "file") {
    return `Attached ${change.file.name}`;
  }
  if (change.kind === "file_failed") {
    return `Could not attach ${change.path}`;
  }
  if (change.kind === "mac") {
    const { title, platform, status } = change;
    const end = {
      done: "",
      failed: " · Failed",
      unknown: " · Result unknown",
      not_run: " · Not done",
    };
    return `On ${ownComputer[platform]}: ${title}${end[status]}`;
  }
  const { isNew, page } = change;
  return page
    ? `${isNew ? "Wrote" : "Changed"} ${page.title} · ${reachOf(page.readers, workspace)}`
    : `Could not ${isNew ? "write" : "change"} a page`;
}

/** Who can open a page. */
export function reachOf(readers: ReaderNames, workspace: string): string {
  if (readers === "everyone") {
    return `Everyone at ${workspace}`;
  }
  const names = [...readers.roles, ...readers.people];
  return names.length > 0
    ? `Shared with ${formatNames(names)}`
    : "Only the owner and roles that read every page";
}

/** Such as “Looked through issues · Urgent, No assignee”. */
export const withFilter = (what: string, filter: Array<string>) =>
  [what, ...(filter.length > 0 ? [filter.join(", ")] : [])].join(" · ");

export const aKind: Record<ProjectKind, string> = {
  project: "a project",
  objective: "an objective",
};

export function nameOfLookup(lookup: Lookup): string {
  switch (lookup.kind) {
    case "search":
      return `Searching for “${lookup.query}”`;
    case "read":
      return lookup.page ? `Opening “${lookup.page.title}”` : "Opening a page";
    case "step":
      return "Reading an earlier step again";
    case "threads":
      return lookup.query === null
        ? "Looking through threads"
        : `Searching threads for “${lookup.query}”`;
    case "thread":
      return lookup.thread ? `Opening “${lookup.thread.title}”` : "Opening a thread";
    case "routines":
      return "Looking through its routines";
    case "routine":
      return lookup.routine ? `Opening “${lookup.routine.name}”` : "Opening a routine";
    case "issues":
      return withFilter(
        lookup.query === null ? "Looking through issues" : `Searching issues for “${lookup.query}”`,
        lookup.filter,
      );
    case "issue":
      return lookup.issue ? `Opening ${lookup.issue.key}` : "Opening an issue";
    case "projects":
      return withFilter(
        lookup.query === null
          ? `Looking through ${lookup.of}s`
          : `Searching ${lookup.of}s for “${lookup.query}”`,
        lookup.filter,
      );
    case "project":
      return lookup.project ? `Opening “${lookup.project.name}”` : `Opening ${aKind[lookup.of]}`;
    case "customers":
      return withFilter(
        lookup.query === null
          ? `Looking through ${manyCustomers[lookup.of]}`
          : `Searching ${manyCustomers[lookup.of]} for “${lookup.query}”`,
        lookup.filter,
      );
    case "customer":
      return lookup.customer ? `Opening “${lookup.customer.name}”` : `Opening a ${lookup.of}`;
    case "report":
      return withFilter("Reading the sales report", lookup.filter);
    case "skill":
      return lookup.file
        ? `Reading ${lookup.file} of the skill “${lookup.name}”`
        : `Loading the skill “${lookup.name}”`;
    case "skills":
      return `Looking for skills about “${lookup.query}”`;
  }
}
