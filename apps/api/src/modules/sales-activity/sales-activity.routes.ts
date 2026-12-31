import { api } from "@company/shared";
import { Hono } from "hono";
import type { AppEnv } from "../../app/handler.ts";
import { defineHandler } from "../../app/handler.ts";
import {
  changeActivity,
  deleteActivity,
  followSales,
  readSalesNews,
} from "./sales-activity.service.ts";
import { logActivity } from "./work.service.ts";

const { salesActivity } = api;

export const salesActivityRoutes = new Hono<AppEnv>();

salesActivityRoutes.post(
  salesActivity.log.path,
  defineHandler(salesActivity.log)(({ var: { runtime, actor } }, { param, json }) =>
    logActivity(runtime, actor, param.workspaceId, json),
  ),
);
salesActivityRoutes.patch(
  salesActivity.change.path,
  defineHandler(salesActivity.change)(({ var: { runtime, actor } }, { param, json }) =>
    changeActivity(runtime, actor, param, json),
  ),
);
salesActivityRoutes.delete(
  salesActivity.delete.path,
  defineHandler(salesActivity.delete)(({ var: { runtime, actor } }, { param }) =>
    deleteActivity(runtime, actor, param),
  ),
);
salesActivityRoutes.put(
  salesActivity.follow.path,
  defineHandler(salesActivity.follow)(({ var: { runtime, actor } }, { param, json }) =>
    followSales(runtime, actor, param.workspaceId, json),
  ),
);
salesActivityRoutes.post(
  salesActivity.markRead.path,
  defineHandler(salesActivity.markRead)(({ var: { runtime, actor } }, { param, json }) =>
    readSalesNews(runtime, actor, param.workspaceId, json),
  ),
);
