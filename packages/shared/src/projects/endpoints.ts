import { z } from "zod";
import { nothing, workspacePath } from "../endpoint.ts";
import type { Endpoints } from "../endpoint.ts";
import {
  changeObjectiveInput,
  changeProjectInput,
  createObjectiveInput,
  createProjectInput,
  objective,
  objectiveSummary,
  postUpdateInput,
  project,
  projectSummary,
  trashedProject,
  workUpdate,
} from "./project.ts";

const projectPath = `${workspacePath}/projects/:projectId` as const;
const objectivePath = `${workspacePath}/objectives/:objectiveId` as const;

export const projectsEndpoints = {
  /** Without those in Trash, by name. */
  projects: {
    method: "GET",
    path: `${workspacePath}/projects`,
    input: nothing,
    output: z.array(projectSummary),
  },
  /**
   * Also makes the page that is its home, which everyone can open. A repeated request gives the
   * project as it is now. Answers `already_created` when it is in Trash, and `invalid` when the lead
   * is no member.
   */
  createProject: {
    method: "POST",
    path: `${workspacePath}/projects`,
    input: createProjectInput,
    output: project,
  },
  /** Projects and objectives. */
  trashedProjects: {
    method: "GET",
    path: `${workspacePath}/projects/trash`,
    input: nothing,
    output: z.array(trashedProject),
  },
  project: { method: "GET", path: projectPath, input: nothing, output: project },
  /**
   * Answers `changed_elsewhere` when what it changes is no longer `from`. Choosing what already
   * applies changes nothing. Answers `invalid` when the new lead is no member, or when the caller
   * cannot open the page to link.
   */
  changeProject: { method: "PATCH", path: projectPath, input: changeProjectInput, output: project },
  /** Moves the project to Trash. Its issues and its pages stay. */
  trashProject: { method: "DELETE", path: projectPath, input: nothing, output: nothing },
  restoreProject: {
    method: "POST",
    path: `${projectPath}/restore`,
    input: nothing,
    output: project,
  },
  /** The newest first. */
  projectUpdates: {
    method: "GET",
    path: `${projectPath}/updates`,
    input: nothing,
    output: z.array(workUpdate),
  },
  /** Nobody can change or delete an update. The next one corrects it. */
  postProjectUpdate: {
    method: "POST",
    path: `${projectPath}/updates`,
    input: postUpdateInput,
    output: nothing,
  },

  /** The same as for projects. `leadId` is the owner. */
  objectives: {
    method: "GET",
    path: `${workspacePath}/objectives`,
    input: nothing,
    output: z.array(objectiveSummary),
  },
  createObjective: {
    method: "POST",
    path: `${workspacePath}/objectives`,
    input: createObjectiveInput,
    output: objective,
  },
  objective: { method: "GET", path: objectivePath, input: nothing, output: objective },
  /** Answers `invalid` when a project to add or remove is not there. */
  changeObjective: {
    method: "PATCH",
    path: objectivePath,
    input: changeObjectiveInput,
    output: objective,
  },
  /** Moves the objective to Trash. Its projects and its home stay. */
  trashObjective: { method: "DELETE", path: objectivePath, input: nothing, output: nothing },
  restoreObjective: {
    method: "POST",
    path: `${objectivePath}/restore`,
    input: nothing,
    output: objective,
  },
  objectiveUpdates: {
    method: "GET",
    path: `${objectivePath}/updates`,
    input: nothing,
    output: z.array(workUpdate),
  },
  postObjectiveUpdate: {
    method: "POST",
    path: `${objectivePath}/updates`,
    input: postUpdateInput,
    output: nothing,
  },
} as const satisfies Endpoints;
