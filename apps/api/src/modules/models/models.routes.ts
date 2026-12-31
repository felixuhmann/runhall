import { api } from "@company/shared";
import { Hono } from "hono";
import type { AppEnv } from "../../app/handler.ts";
import { defineHandler } from "../../app/handler.ts";
import {
  addModel,
  listChoices,
  listModels,
  listOffered,
  pickDefaultModel,
  removeConnection,
  removeModel,
  saveConnection,
  setBudget,
} from "./models.service.ts";
import { readBudget, setPersonBudget } from "./person-budgets.service.ts";
import { readOwnUsage, readSpending } from "./spending.service.ts";

const { models, spending } = api;

export const modelRoutes = new Hono<AppEnv>();

modelRoutes.get(
  spending.readPersonBudget.path,
  defineHandler(spending.readPersonBudget)(({ var: { runtime, actor } }, { param }) =>
    readBudget(runtime, actor, param),
  ),
);
modelRoutes.put(
  spending.setPersonBudget.path,
  defineHandler(spending.setPersonBudget)(({ var: { runtime, actor } }, { param, json }) =>
    setPersonBudget(runtime, actor, param, json.budget),
  ),
);
modelRoutes.post(
  spending.read.path,
  defineHandler(spending.read)(({ var: { runtime, actor } }, { param, json }) =>
    readSpending(runtime, actor, param.workspaceId, json),
  ),
);
modelRoutes.post(
  spending.readOwn.path,
  defineHandler(spending.readOwn)(({ var: { runtime, actor } }, { param, json }) =>
    readOwnUsage(runtime, actor, param.workspaceId, json.month),
  ),
);
modelRoutes.get(
  models.listChoices.path,
  defineHandler(models.listChoices)(({ var: { runtime, actor } }, { param }) =>
    listChoices(runtime, actor, param.workspaceId),
  ),
);
modelRoutes.get(
  models.readSettings.path,
  defineHandler(models.readSettings)(({ var: { runtime, actor } }, { param }) =>
    listModels(runtime, actor, param.workspaceId),
  ),
);
modelRoutes.put(
  models.saveConnection.path,
  defineHandler(models.saveConnection)(({ var: { runtime, actor } }, { param, json }) =>
    saveConnection(runtime, actor, param, json),
  ),
);
modelRoutes.delete(
  models.removeConnection.path,
  defineHandler(models.removeConnection)(({ var: { runtime, actor } }, { param }) =>
    removeConnection(runtime, actor, param),
  ),
);
modelRoutes.get(
  models.listOffered.path,
  defineHandler(models.listOffered)(({ var: { runtime, actor } }, { param }) =>
    listOffered(runtime, actor, param),
  ),
);
modelRoutes.post(
  models.add.path,
  defineHandler(models.add)(({ var: { runtime, actor } }, { param, json }) =>
    addModel(runtime, actor, param, json.name),
  ),
);
modelRoutes.post(
  models.remove.path,
  defineHandler(models.remove)(({ var: { runtime, actor } }, { param, json }) =>
    removeModel(runtime, actor, param, json.name),
  ),
);
modelRoutes.put(
  models.setDefault.path,
  defineHandler(models.setDefault)(({ var: { runtime, actor } }, { param, json }) =>
    pickDefaultModel(runtime, actor, param.workspaceId, json),
  ),
);
modelRoutes.put(
  models.setBudget.path,
  defineHandler(models.setBudget)(({ var: { runtime, actor } }, { param, json }) =>
    setBudget(runtime, actor, param, json.budget),
  ),
);
