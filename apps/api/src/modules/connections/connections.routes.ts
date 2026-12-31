import { api } from "@company/shared";
import { Hono } from "hono";
import type { MiddlewareHandler } from "hono";
import type { AppEnv } from "../../app/handler.ts";
import { defineHandler } from "../../app/handler.ts";
import { setAgentTools } from "../agents/change.service.ts";
import { changeAccount } from "./accounts.service.ts";
import { callbackPath } from "./connections.rules.ts";
import { addServer, listServers, removeServer } from "./connections.service.ts";
import { beginSignIn, finishSignIn } from "./sign-in.service.ts";

const { toolServers } = api;

/** Also for a refusal. */
const noStore: MiddlewareHandler<AppEnv> = async (c, next) => {
  c.header("cache-control", "no-store");
  await next();
};

export const connectionRoutes = new Hono<AppEnv>();

connectionRoutes.get(
  toolServers.list.path,
  defineHandler(toolServers.list)(({ var: { runtime, actor } }, { param }) =>
    listServers(runtime, actor.id, param.workspaceId),
  ),
);
connectionRoutes.get(
  toolServers.listOfAgent.path,
  defineHandler(toolServers.listOfAgent)(({ var: { runtime, actor } }, { param }) =>
    listServers(runtime, actor.id, param.workspaceId, param.agentId),
  ),
);
connectionRoutes.put(
  toolServers.add.path,
  defineHandler(toolServers.add)(({ var: { runtime, actor } }, { param, json }) =>
    addServer(runtime, actor.id, param, json),
  ),
);
connectionRoutes.delete(
  toolServers.remove.path,
  defineHandler(toolServers.remove)(({ var: { runtime, actor } }, { param }) =>
    removeServer(runtime, actor.id, param),
  ),
);
connectionRoutes.post(
  toolServers.connect.path,
  defineHandler(
    toolServers.connect,
    noStore,
  )(({ req, var: { runtime, actor, sessionId } }, { param, json }) =>
    beginSignIn(runtime, actor.id, sessionId, param, json, req.raw.signal),
  ),
);
// The page of another company sends the browser here, so there is no contract.
connectionRoutes.get(callbackPath, async (c) => {
  const { runtime } = c.var;
  c.header("cache-control", "no-store");
  c.header("referrer-policy", "no-referrer");
  const user = await runtime.auth.getSession({
    headers: c.req.raw.headers,
    query: { disableRefresh: true },
  });
  if (!user) {
    return c.redirect("/sign-in", 303);
  }
  return c.redirect(
    await finishSignIn(
      runtime,
      user.user.id,
      user.session.id,
      new URL(c.req.url).searchParams,
      c.req.raw.signal,
    ),
    303,
  );
});
connectionRoutes.patch(
  toolServers.changeAccount.path,
  defineHandler(toolServers.changeAccount)(({ req, var: { runtime, actor } }, { param, json }) =>
    changeAccount(runtime, actor.id, param, json, req.raw.signal),
  ),
);
connectionRoutes.put(
  toolServers.setToolsOfAgent.path,
  defineHandler(toolServers.setToolsOfAgent)(({ var: { runtime, actor } }, { param, json }) =>
    setAgentTools(runtime, actor, param, json),
  ),
);
