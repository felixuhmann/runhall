import { api } from "@company/shared";
import { Hono } from "hono";
import type { AppEnv } from "../../app/handler.ts";
import { defineHandler } from "../../app/handler.ts";
import { listTools, setTool, skillServers } from "./tools.service.ts";

const { agentTools } = api;

export const toolRoutes = new Hono<AppEnv>();

toolRoutes.get(
  agentTools.listSkillServers.path,
  defineHandler(agentTools.listSkillServers)(({ var: { runtime, actor } }, { param }) =>
    skillServers(runtime, actor.id, param),
  ),
);
toolRoutes.get(
  agentTools.list.path,
  defineHandler(agentTools.list)(({ var: { runtime, actor } }, { param }) =>
    listTools(runtime, actor, param),
  ),
);
toolRoutes.put(
  agentTools.set.path,
  defineHandler(agentTools.set)(({ var: { runtime, actor } }, { param, json }) =>
    setTool(runtime, actor, param, json),
  ),
);
