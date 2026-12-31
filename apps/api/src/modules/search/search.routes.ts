import { api } from "@company/shared";
import { Hono } from "hono";
import type { AppEnv } from "../../app/handler.ts";
import { defineHandler } from "../../app/handler.ts";
import { search } from "./search.service.ts";

export const searchRoutes = new Hono<AppEnv>();

searchRoutes.post(
  api.search.find.path,
  defineHandler(api.search.find)(({ var: { runtime, actor } }, { param, json }) =>
    search(runtime, actor, param.workspaceId, json.query),
  ),
);
