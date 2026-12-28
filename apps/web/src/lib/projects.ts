import { projectStatus, projectStatusName } from "@company/shared";
import type {
  ChangeProjectInput,
  Milestone,
  Progress,
  ProjectActivity,
  ProjectStatus,
  ProjectSummary,
  Project,
} from "@company/shared";
import { createSerializer, parseAsStringLiteral, useQueryStates } from "nuqs";
import type { inferParserType } from "nuqs";
import { codeOf } from "./api.ts";
import { formatDay, listOf } from "./issues.ts";
import { explain } from "./messages.ts";

export const projectViews = ["all", "mine", "trash"] as const;
export type ProjectView = (typeof projectViews)[number];
export const projectViewName: Record<ProjectView, string> = {
  all: "All",
  mine: "My projects",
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
export const projectPath = (workspaceId: string, projectId: string) =>
  `/w/${workspaceId}/projects/${projectId}`;

/** Those of a view. `mine` are the ones that this person leads. */
export const projectsIn = (view: ProjectView, projects: Array<ProjectSummary>, userId: string) =>
  view === "mine" ? projects.filter(({ lead }) => lead?.userId === userId) : projects;

/** Rounded down, so that 100 means that nothing is left. */
export const percentOf = ({ done, of }: Progress) => (of === 0 ? 0 : Math.floor((done / of) * 100));
export const countOf = ({ done, of }: Progress, one: string) =>
  `${done} of ${of} ${of === 1 ? one : `${one}s`}`;

/** Where a milestone stands, in the words and the picture of a project. */
export const milestoneStatus = ({ isDone, progress }: Milestone): ProjectStatus =>
  isDone ? "completed" : progress.done > 0 ? "in_progress" : "planned";

const describeDay = (day: "start" | "target", from: string | null, to: string | null) =>
  to === null
    ? `removed the ${day} day${from ? ` of ${formatDay(from, true)}` : ""}`
    : from === null
      ? `set the ${day} day to ${formatDay(to, true)}`
      : `changed the ${day} day from ${formatDay(from, true)} to ${formatDay(to, true)}`;

export function describeProjectActivity(line: ProjectActivity): string {
  const who = line.by.name;
  switch (line.kind) {
    case "created":
      return `${who} created this project`;
    case "name":
      return `${who} renamed it from “${line.from}” to “${line.to}”`;
    case "summary":
      return `${who} ${line.to === null ? "removed" : line.from === null ? "wrote" : "changed"} the summary`;
    case "status":
      return `${who} moved it from ${projectStatusName[line.from]} to ${projectStatusName[line.to]}`;
    case "lead":
      return line.to
        ? line.from
          ? `${who} changed the lead from ${line.from.name} to ${line.to.name}`
          : `${who} made ${line.to.name} the lead`
        : `${who} removed the lead ${line.from?.name ?? ""}`;
    case "start":
    case "target":
      return `${who} ${describeDay(line.kind, line.from, line.to)}`;
    case "lead_left":
      return `${line.who.name} left the workspace, so this project has no lead`;
    case "trashed":
      return `${who} moved it to Trash`;
    case "restored":
      return `${who} restored it from Trash`;
  }
}

/** Why a change was not saved. What someone else did instead comes from the newest line about it. */
export function describeProjectRefusal(
  error: unknown,
  input: ChangeProjectInput,
  { activity, links }: Pick<Project, "activity" | "links">,
): string {
  const { property } = input;
  const code = codeOf(error);
  if (code === "not_found") {
    return "Someone moved this project to Trash.";
  }
  if (code === "invalid" && property === "lead") {
    return "This person is no longer in the workspace. Your change was not saved.";
  }
  if (code === "invalid" && property === "link") {
    return "This page is no longer there. The link was not added.";
  }
  if (code !== "changed_elsewhere") {
    return explain(error);
  }
  if (input.property === "link") {
    const { to } = input;
    const known = links.find(
      (link) => link.kind === "web" && to.kind === "web" && link.url === to.url,
    );
    return known
      ? `This address is already linked as “${known.title}”.`
      : "This changed elsewhere. The link was not added.";
  }
  const line = activity.findLast(
    ({ kind }) => kind === property || (kind === "lead_left" && property === "lead"),
  );
  return `${line ? describeProjectActivity(line) : "This changed elsewhere"}. Your change was not saved.`;
}
