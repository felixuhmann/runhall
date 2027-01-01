import { leadName, projectStatusName } from "@company/shared";
import type {
  ChangeObjectiveInput,
  ChangeProjectInput,
  Objective,
  Project,
  ProjectActivity,
  ProjectKind,
} from "@company/shared";
import { CUSTOMER_GONE, describeCustomer } from "@/features/issues/model/wording";
import { explain } from "@/lib/api/explain";
import { codeOf, isUnanswered } from "@/lib/api/refusal";
import { formatDay } from "@/lib/format/time";

/** The local day of an update, such as 5 Jan. Swedish writes a day as an address does. */
export const formatUpdateDay = (instant: string) =>
  formatDay(new Date(instant).toLocaleDateString("sv"));

function describeDay(day: "start" | "target", from: string | null, to: string | null) {
  if (to === null) {
    return `removed the ${day} day${from ? ` of ${formatDay(from, true)}` : ""}`;
  }
  return from === null
    ? `set the ${day} day to ${formatDay(to, true)}`
    : `changed the ${day} day from ${formatDay(from, true)} to ${formatDay(to, true)}`;
}

export function describeProjectActivity(line: ProjectActivity, kind: ProjectKind): string {
  const who = line.by.name;
  const lead = leadName[kind].toLowerCase();
  switch (line.kind) {
    case "created":
      return `${who} created this ${kind}`;
    case "name":
      return `${who} renamed it from “${line.from}” to “${line.to}”`;
    case "summary":
      if (line.to === null) {
        return `${who} removed the summary`;
      }
      return `${who} ${line.from === null ? "wrote" : "changed"} the summary`;
    case "status":
      return `${who} moved it from ${projectStatusName[kind][line.from]} to ${projectStatusName[kind][line.to]}`;
    case "lead":
      if (!line.to) {
        return `${who} removed the ${lead} ${line.from?.name ?? ""}`;
      }
      return line.from
        ? `${who} changed the ${lead} from ${line.from.name} to ${line.to.name}`
        : `${who} made ${line.to.name} the ${lead}`;
    case "start":
    case "target":
      return `${who} ${describeDay(line.kind, line.from, line.to)}`;
    case "customer":
      return `${who} ${describeCustomer(line.from, line.to)}`;
    case "deal":
      return `${who} ${line.added ? "linked" : "removed"} the deal ${line.deal.name}`;
    case "lead_left":
      return `${line.who.name} left the workspace, so this ${kind} has no ${lead}`;
    case "trashed":
      return `${who} moved it to Trash`;
    case "restored":
      return `${who} restored it from Trash`;
  }
}

type Refused = Pick<Project, "kind" | "activity" | "links"> | Pick<Objective, "kind" | "activity">;
/** Why a change was not saved. What someone else did instead comes from the newest line about it. */
export function describeProjectRefusal(
  error: unknown,
  input: ChangeProjectInput | ChangeObjectiveInput,
  project: Refused,
): string {
  const { kind, activity } = project;
  const { property } = input;
  const code = codeOf(error);
  if (code === "not_found") {
    return `Someone moved this ${kind} to Trash.`;
  }
  if (code === "invalid" && property === "lead") {
    return "This person is no longer in the workspace. Your change was not saved.";
  }
  if (code === "invalid" && property === "customer") {
    return CUSTOMER_GONE;
  }
  if (code === "invalid" && property === "link") {
    return "This page is no longer there. The link was not added.";
  }
  if (code === "invalid" && property === "project") {
    return "This project is no longer there. Your change was not saved.";
  }
  if (code !== "changed_elsewhere") {
    return explain(error);
  }
  if (input.property === "link" && project.kind === "project") {
    const { to } = input;
    const known = project.links.find(
      (link) => link.kind === "web" && to.kind === "web" && link.url === to.url,
    );
    return known
      ? `This address is already linked as “${known.title}”.`
      : "This changed elsewhere. The link was not added.";
  }
  const line = activity.findLast(
    (it) => it.kind === property || (it.kind === "lead_left" && property === "lead"),
  );
  return `${line ? describeProjectActivity(line, kind) : "This changed elsewhere"}. Your change was not saved.`;
}

/** Why an update was not posted. */
export function describeUpdateRefusal(error: Error, kind: ProjectKind): string {
  if (codeOf(error) === "not_found") {
    return `Someone moved this ${kind} to Trash. Your update was not posted.`;
  }
  return isUnanswered(error)
    ? "We could not confirm the post. Post again with the same words, and it is there only once."
    : explain(error);
}
