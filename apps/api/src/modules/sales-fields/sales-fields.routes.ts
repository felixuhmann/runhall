import { api } from "@company/shared";
import { Hono } from "hono";
import type { AppEnv } from "../../app/handler.ts";
import { defineHandler } from "../../app/handler.ts";
import { countFieldUses, listFields } from "./sales-fields.service.ts";
import { changeSalesSettings } from "./settings.service.ts";

const { salesFields } = api;

export const salesFieldRoutes = new Hono<AppEnv>();

salesFieldRoutes.get(
  salesFields.list.path,
  defineHandler(salesFields.list)(({ var: { runtime, actor } }, { param }) =>
    listFields(runtime, actor, param.workspaceId),
  ),
);
salesFieldRoutes.get(
  salesFields.countUses.path,
  defineHandler(salesFields.countUses)(({ var: { runtime, actor } }, { param }) =>
    countFieldUses(runtime, actor, param.workspaceId, param.fieldId),
  ),
);
salesFieldRoutes.patch(
  salesFields.changeSettings.path,
  defineHandler(salesFields.changeSettings)(({ var: { runtime, actor } }, { param, json }) =>
    changeSalesSettings(runtime, actor, param.workspaceId, json),
  ),
);
