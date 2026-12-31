import { api } from "@company/shared";
import { Hono } from "hono";
import type { AppEnv } from "../../app/handler.ts";
import { defineHandler } from "../../app/handler.ts";
import { changeProject } from "./change.service.ts";
import {
  createProject,
  listObjectives,
  listProjects,
  listTrashedProjects,
  readProject,
  restoreProject,
  trashProject,
} from "./projects.service.ts";
import { listUpdates, postUpdate } from "./updates.service.ts";

const { projects, objectives } = api;
/** What a path about a project or an objective is about. */
const aProject = ({ workspaceId, projectId }: { workspaceId: string; projectId: string }) =>
  ({ workspaceId, kind: "project", id: projectId }) as const;

const anObjective = ({ workspaceId, objectiveId }: { workspaceId: string; objectiveId: string }) =>
  ({ workspaceId, kind: "objective", id: objectiveId }) as const;

export const projectRoutes = new Hono<AppEnv>();

projectRoutes.get(
  projects.list.path,
  defineHandler(projects.list)(({ var: { runtime, actor } }, { param }) =>
    listProjects(runtime, actor, param.workspaceId),
  ),
);
projectRoutes.get(
  objectives.list.path,
  defineHandler(objectives.list)(({ var: { runtime, actor } }, { param }) =>
    listObjectives(runtime, actor, param.workspaceId),
  ),
);
// Ahead of the project, whose path fits it too.
projectRoutes.get(
  projects.listTrash.path,
  defineHandler(projects.listTrash)(({ var: { runtime, actor } }, { param }) =>
    listTrashedProjects(runtime, actor, param.workspaceId),
  ),
);
projectRoutes.post(
  projects.create.path,
  defineHandler(projects.create)(({ var: { runtime, actor } }, { param, json }) =>
    createProject(runtime, actor, { ...param, kind: "project" }, json),
  ),
);
projectRoutes.post(
  objectives.create.path,
  defineHandler(objectives.create)(({ var: { runtime, actor } }, { param, json }) =>
    createProject(runtime, actor, { ...param, kind: "objective" }, { ...json, companyId: null }),
  ),
);
projectRoutes.get(
  projects.read.path,
  defineHandler(projects.read)(({ var: { runtime, actor } }, { param }) =>
    readProject(runtime, actor, aProject(param)),
  ),
);
projectRoutes.get(
  objectives.read.path,
  defineHandler(objectives.read)(({ var: { runtime, actor } }, { param }) =>
    readProject(runtime, actor, anObjective(param)),
  ),
);
projectRoutes.patch(
  projects.change.path,
  defineHandler(projects.change)(({ var: { runtime, actor } }, { param, json }) =>
    changeProject(runtime, actor, aProject(param), json),
  ),
);
projectRoutes.patch(
  objectives.change.path,
  defineHandler(objectives.change)(({ var: { runtime, actor } }, { param, json }) =>
    changeProject(runtime, actor, anObjective(param), json),
  ),
);
projectRoutes.delete(
  projects.trash.path,
  defineHandler(projects.trash)(({ var: { runtime, actor } }, { param }) =>
    trashProject(runtime, actor, aProject(param)),
  ),
);
projectRoutes.delete(
  objectives.trash.path,
  defineHandler(objectives.trash)(({ var: { runtime, actor } }, { param }) =>
    trashProject(runtime, actor, anObjective(param)),
  ),
);
projectRoutes.post(
  projects.restore.path,
  defineHandler(projects.restore)(({ var: { runtime, actor } }, { param }) =>
    restoreProject(runtime, actor, aProject(param)),
  ),
);
projectRoutes.post(
  objectives.restore.path,
  defineHandler(objectives.restore)(({ var: { runtime, actor } }, { param }) =>
    restoreProject(runtime, actor, anObjective(param)),
  ),
);
projectRoutes.get(
  projects.listUpdates.path,
  defineHandler(projects.listUpdates)(({ var: { runtime, actor } }, { param }) =>
    listUpdates(runtime, actor, aProject(param)),
  ),
);
projectRoutes.get(
  objectives.listUpdates.path,
  defineHandler(objectives.listUpdates)(({ var: { runtime, actor } }, { param }) =>
    listUpdates(runtime, actor, anObjective(param)),
  ),
);
projectRoutes.post(
  projects.postUpdate.path,
  defineHandler(projects.postUpdate)(({ var: { runtime, actor } }, { param, json }) =>
    postUpdate(runtime, actor, aProject(param), json),
  ),
);
projectRoutes.post(
  objectives.postUpdate.path,
  defineHandler(objectives.postUpdate)(({ var: { runtime, actor } }, { param, json }) =>
    postUpdate(runtime, actor, anObjective(param), json),
  ),
);
