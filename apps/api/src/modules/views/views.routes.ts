import { api } from "@company/shared";
import { Hono } from "hono";
import type { AppEnv } from "../../app/handler.ts";
import { defineHandler } from "../../app/handler.ts";
import { createView, deleteView, renameView, updateView } from "./views.service.ts";

const { views } = api;

export const viewRoutes = new Hono<AppEnv>();

viewRoutes.post(
  views.create.path,
  defineHandler(views.create)(({ var: { runtime, actor } }, { param, json }) =>
    createView(runtime, actor, param.workspaceId, json),
  ),
);
viewRoutes.patch(
  views.rename.path,
  defineHandler(views.rename)(({ var: { runtime, actor } }, { param, json }) =>
    renameView(runtime, actor, param, json.name),
  ),
);
viewRoutes.put(
  views.update.path,
  defineHandler(views.update)(({ var: { runtime, actor } }, { param, json }) =>
    updateView(runtime, actor, param, json),
  ),
);
viewRoutes.delete(
  views.delete.path,
  defineHandler(views.delete)(({ var: { runtime, actor } }, { param }) =>
    deleteView(runtime, actor, param),
  ),
);
