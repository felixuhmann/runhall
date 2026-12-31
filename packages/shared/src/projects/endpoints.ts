import { z } from "zod";
import { inWorkspace, nothing, workspacePath } from "../endpoint.ts";
import type { Contracts } from "../endpoint.ts";
import { id } from "../primitives.ts";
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
const ofProject = inWorkspace.extend({ projectId: id });
const ofObjective = inWorkspace.extend({ objectiveId: id });

export const projects = {
  /** Without those in Trash, by name. */
  list: {
    method: "GET",
    path: `${workspacePath}/projects`,
    param: inWorkspace,
    response: z.array(projectSummary),
  },
  /**
   * Also makes the page that is its home, which everyone can open. A repeated request gives the
   * project as it is now. Answers `already_created` when it is in Trash, and `invalid` when the lead
   * is no member.
   */
  create: {
    method: "POST",
    path: `${workspacePath}/projects`,
    param: inWorkspace,
    json: createProjectInput,
    response: project,
  },
  /** Projects and objectives. */
  listTrash: {
    method: "GET",
    path: `${workspacePath}/projects/trash`,
    param: inWorkspace,
    response: z.array(trashedProject),
  },
  read: { method: "GET", path: projectPath, param: ofProject, response: project },
  /**
   * Answers `changed_elsewhere` when what it changes is no longer `from`. Choosing what already
   * applies changes nothing. Answers `invalid` when the new lead is no member, or when the caller
   * cannot open the page to link.
   */
  change: {
    method: "PATCH",
    path: projectPath,
    param: ofProject,
    json: changeProjectInput,
    response: project,
  },
  /** Moves the project to Trash. Its issues and its pages stay. */
  trash: { method: "DELETE", path: projectPath, param: ofProject, response: nothing },
  restore: { method: "POST", path: `${projectPath}/restore`, param: ofProject, response: project },
  /** The newest first. */
  listUpdates: {
    method: "GET",
    path: `${projectPath}/updates`,
    param: ofProject,
    response: z.array(workUpdate),
  },
  /** Nobody can change or delete an update. The next one corrects it. */
  postUpdate: {
    method: "POST",
    path: `${projectPath}/updates`,
    param: ofProject,
    json: postUpdateInput,
    response: nothing,
  },
} as const satisfies Contracts;

export const objectives = {
  /** The same as for projects. `leadId` is the owner. */
  list: {
    method: "GET",
    path: `${workspacePath}/objectives`,
    param: inWorkspace,
    response: z.array(objectiveSummary),
  },
  create: {
    method: "POST",
    path: `${workspacePath}/objectives`,
    param: inWorkspace,
    json: createObjectiveInput,
    response: objective,
  },
  read: { method: "GET", path: objectivePath, param: ofObjective, response: objective },
  /** Answers `invalid` when a project to add or remove is not there. */
  change: {
    method: "PATCH",
    path: objectivePath,
    param: ofObjective,
    json: changeObjectiveInput,
    response: objective,
  },
  /** Moves the objective to Trash. Its projects and its home stay. */
  trash: { method: "DELETE", path: objectivePath, param: ofObjective, response: nothing },
  restore: {
    method: "POST",
    path: `${objectivePath}/restore`,
    param: ofObjective,
    response: objective,
  },
  listUpdates: {
    method: "GET",
    path: `${objectivePath}/updates`,
    param: ofObjective,
    response: z.array(workUpdate),
  },
  postUpdate: {
    method: "POST",
    path: `${objectivePath}/updates`,
    param: ofObjective,
    json: postUpdateInput,
    response: nothing,
  },
} as const satisfies Contracts;
