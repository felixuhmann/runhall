import { api } from "@company/shared";
import { Hono } from "hono";
import type { MiddlewareHandler } from "hono";
import type { AppEnv } from "../../app/handler.ts";
import { defineHandler } from "../../app/handler.ts";
import { isSignedIn, openSocket } from "../../app/live.ts";
import { Problem } from "../../platform/problem.ts";
import { readComputer, resetComputer, wakeComputer } from "./computers.service.ts";
import { relay } from "./desktop.routes.ts";
import { desktopFor, screenFor } from "./desktop.service.ts";

const { computers, desktops } = api;

/** Browsers let any website open a socket, and send the cookies along. */
const sameOrigin: MiddlewareHandler<AppEnv> = async ({ req, var: { runtime } }, next) => {
  if (req.header("origin") !== runtime.baseUrl) {
    throw new Problem("forbidden");
  }
  await next();
};

export const computerRoutes = new Hono<AppEnv>();

computerRoutes.get(
  desktops.read.path,
  defineHandler(desktops.read)(({ var: { runtime, actor } }, { param }) =>
    desktopFor(runtime, actor, param, "look"),
  ),
);
computerRoutes.get(
  desktops.watch.path,
  defineHandler(
    desktops.watch,
    sameOrigin,
  )(async (c, { param }) => {
    const { runtime, actor, closing } = c.var;
    const screen = await screenFor(runtime, actor, param);
    if (!screen) {
      throw new Problem("server_unavailable");
    }
    return openSocket(c, (client) => {
      relay(runtime, actor, param, screen, client, () => isSignedIn(c), closing);
    });
  }),
);
computerRoutes.put(
  desktops.takeOver.path,
  defineHandler(desktops.takeOver)(({ var: { runtime, actor } }, { param }) =>
    desktopFor(runtime, actor, param, "take"),
  ),
);
computerRoutes.delete(
  desktops.handBack.path,
  defineHandler(desktops.handBack)(({ var: { runtime, actor } }, { param }) =>
    desktopFor(runtime, actor, param, "give"),
  ),
);
computerRoutes.get(
  computers.read.path,
  defineHandler(computers.read)(({ var: { runtime, actor } }, { param }) =>
    readComputer(runtime, actor, param),
  ),
);
computerRoutes.post(
  computers.wake.path,
  defineHandler(computers.wake)(({ var: { runtime, actor } }, { param }) =>
    wakeComputer(runtime, actor, param),
  ),
);
computerRoutes.post(
  computers.reset.path,
  defineHandler(computers.reset)(({ var: { runtime, actor } }, { param }) =>
    resetComputer(runtime, actor, param),
  ),
);
