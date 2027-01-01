import { projectStatus } from "@company/shared";
import type { ProjectKind } from "@company/shared";
import { createSerializer, parseAsStringLiteral } from "nuqs";
import type { inferParserType } from "nuqs";
import { listOf } from "@/lib/address";

const projectViews = ["all", "mine", "at-risk", "trash"] as const;
export type ProjectView = (typeof projectViews)[number];
export const projectViewName: Record<ProjectView, string> = {
  all: "All",
  mine: "My projects",
  "at-risk": "At risk",
  trash: "Trash",
};

export const address = {
  view: parseAsStringLiteral(projectViews).withDefault("all"),
  status: listOf(projectStatus),
};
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

/** A project has all of them, an objective no issues of its own. */
export type ProjectTab = "overview" | "issues" | "updates";

/** The list that a project or an objective is in. */
export const areaOf = (workspaceId: string, kind: ProjectKind) =>
  kind === "project"
    ? { label: "Projects", to: projectsPath(workspaceId) }
    : { label: "Objectives", to: objectivesPath(workspaceId) };
