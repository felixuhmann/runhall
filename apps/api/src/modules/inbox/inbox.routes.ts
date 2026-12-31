import { api } from "@company/shared";
import { Hono } from "hono";
import type { AppEnv } from "../../app/handler.ts";
import { defineHandler } from "../../app/handler.ts";
import { readInbox } from "./inbox.service.ts";

const { inbox } = api;

export const inboxRoutes = new Hono<AppEnv>();

inboxRoutes.get(
  inbox.list.path,
  defineHandler(inbox.list)(({ var: { runtime, actor } }, { param }) =>
    readInbox(runtime, actor, param.workspaceId),
  ),
);
