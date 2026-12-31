import { isOpenProject, leadName, projectStatus, projectStatusName } from "@company/shared";
import type {
  ChangeObjectiveInput,
  ChangeProjectInput,
  Milestone,
  Objective,
  Progress,
  Project,
  ProjectActivity,
  ProjectKind,
  ProjectStatus,
  ProjectSummary,
} from "@company/shared";
import { createSerializer, parseAsStringLiteral, useQueryStates } from "nuqs";
import type { inferParserType } from "nuqs";
import { CUSTOMER_GONE, describeCustomer, listOf } from "@/features/issues/model/issues";
import { explain } from "@/lib/api/explain";
import { codeOf } from "@/lib/api/refusal";
import { formatDay } from "@/lib/format/time";

const projectViews = ["all", "mine", "at-risk", "trash"] as const;
export type ProjectView = (typeof projectViews)[number];
export const projectViewName: Record<ProjectView, string> = {
  all: "All",
  mine: "My projects",
  "at-risk": "At risk",
  trash: "Trash",
};

const address = {
  view: parseAsStringLiteral(projectViews).withDefault("all"),
  status: listOf(projectStatus),
};
export const useProjectAddress = () => useQueryStates(address);
const withAddress = createSerializer(address);
export const projectsPath = (
  workspaceId: string,
  shown: Partial<inferParserType<typeof address>> = {},
) => withAddress(`/w/${workspaceId}/projects`, shown);
export const objectivesPath = (workspaceId: string) => `/w/${workspaceId}/projects/objectives`;
/** An objective or a project, wherever something leads to it. */
export interface Target {
  kind: ProjectKind;
  id: string;
}
export const projectPath = (workspaceId: string, { kind, id }: Target) =>
  kind === "objective"
    ? `${objectivesPath(workspaceId)}/${id}`
    : `/w/${workspaceId}/projects/${id}`;

const isAtRisk = ({ status, latest }: ProjectSummary) =>
  isOpenProject(status) && latest !== null && latest.health !== "on_track";

/** Those of a view. `mine` are the ones that this person leads. */
export const projectsIn = (view: ProjectView, projects: Array<ProjectSummary>, userId: string) =>
  view === "mine"
    ? projects.filter(({ lead }) => lead?.userId === userId)
    : view === "at-risk"
      ? projects.filter(isAtRisk)
      : projects;

/** The local day of an update, such as 5 Jan. Swedish writes a day as an address does. */
export const formatUpdateDay = (instant: string) =>
  formatDay(new Date(instant).toLocaleDateString("sv"));

/** Rounded down, so that 100 means that nothing is left. */
export const percentOf = ({ done, of }: Progress) => (of === 0 ? 0 : Math.floor((done / of) * 100));
export const countOf = ({ done, of }: Progress, one: string) =>
  `${done} of ${of} ${of === 1 ? one : `${one}s`}`;

/** How many projects of an objective are completed. */
export const countProjects = (progress: Progress) =>
  progress.of === 0 ? "No projects to count" : countOf(progress, "project");

/** Where a milestone stands, in the words and the picture of a project. */
export const milestoneStatus = ({ isDone, progress }: Milestone): ProjectStatus =>
  isDone ? "completed" : progress.done > 0 ? "in_progress" : "planned";

const describeDay = (day: "start" | "target", from: string | null, to: string | null) =>
  to === null
    ? `removed the ${day} day${from ? ` of ${formatDay(from, true)}` : ""}`
    : from === null
      ? `set the ${day} day to ${formatDay(to, true)}`
      : `changed the ${day} day from ${formatDay(from, true)} to ${formatDay(to, true)}`;

export function describeProjectActivity(line: ProjectActivity, kind: ProjectKind): string {
  const who = line.by.name;
  const lead = leadName[kind].toLowerCase();
  switch (line.kind) {
    case "created":
      return `${who} created this ${kind}`;
    case "name":
      return `${who} renamed it from “${line.from}” to “${line.to}”`;
    case "summary":
      return `${who} ${line.to === null ? "removed" : line.from === null ? "wrote" : "changed"} the summary`;
    case "status":
      return `${who} moved it from ${projectStatusName[kind][line.from]} to ${projectStatusName[kind][line.to]}`;
    case "lead":
      return line.to
        ? line.from
          ? `${who} changed the ${lead} from ${line.from.name} to ${line.to.name}`
          : `${who} made ${line.to.name} the ${lead}`
        : `${who} removed the ${lead} ${line.from?.name ?? ""}`;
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
