import {
  api,
  DEVICE_HEADER,
  DEVICE_REQUEST_MINUTES,
  RUNNER_PATH,
  RUNNER_VERSION_HEADER,
} from "@company/shared";
import { Hono } from "hono";
import type { Context, HonoRequest } from "hono";
import { rateLimiter } from "hono-rate-limiter";
import type { WebSocket } from "ws";
import type { AppEnv } from "../../app/handler.ts";
import { defineHandler, defineOpenHandler } from "../../app/handler.ts";
import { openSocket } from "../../app/live.ts";
import { Problem } from "../../platform/problem.ts";
import {
  allowDevice,
  deviceOf,
  disconnectDevice,
  listDevices,
  readDeviceRequest,
  readDeviceState,
  refreshDevice,
  refuseDevice,
  requestDevice,
} from "./devices.service.ts";
import type { DeviceOfKey, RunnerFiles } from "./devices.service.ts";
import { readPlanUsage } from "./plan-usage.service.ts";

const { devices } = api;

/** Instead of a session. It never stands in an address, which servers write into their logs. */
function keyIn(req: HonoRequest): string {
  const [, key] = /^Bearer (\S+)$/u.exec(req.header("authorization") ?? "") ?? [];
  if (!key) {
    throw new Problem("unauthenticated");
  }
  return key;
}

interface Options {
  /** Caps the computers that one address can ask to connect. Counts are kept in this process. */
  clientAddress: (c: Context<AppEnv, string>) => string;
  runner: RunnerFiles;
  sockets: { hold: (device: DeviceOfKey, socket: WebSocket) => Promise<void> };
}

export function deviceRoutes({ clientAddress, runner, sockets }: Options) {
  const routes = new Hono<AppEnv>();

  routes.post(
    devices.readPlanUsage.path,
    defineHandler(devices.readPlanUsage)(({ var: { runtime, actor } }, { param, json }) =>
      readPlanUsage(runtime, actor, param.workspaceId, json.period),
    ),
  );
  routes.use(
    devices.request.path,
    rateLimiter<AppEnv>({
      windowMs: DEVICE_REQUEST_MINUTES * 60 * 1000,
      limit: 10,
      keyGenerator: clientAddress,
      skip: (c) => !c.var.hasLimits,
      handler: () => {
        throw new Problem("too_many_requests");
      },
    }),
  );
  routes.post(
    devices.request.path,
    defineOpenHandler(devices.request)(({ var: { runtime } }, { json }) =>
      requestDevice(runtime, json),
    ),
  );
  routes.get(
    devices.readRequest.path,
    defineHandler(devices.readRequest)(({ var: { runtime } }, { param }) =>
      readDeviceRequest(runtime, param.requestId),
    ),
  );
  routes.delete(
    devices.refuse.path,
    defineHandler(devices.refuse)(({ var: { runtime } }, { param }) =>
      refuseDevice(runtime, param.requestId),
    ),
  );
  routes.post(
    devices.allow.path,
    defineHandler(devices.allow)(({ var: { runtime, actor } }, { param, json }) =>
      allowDevice(runtime, actor, param.workspaceId, json),
    ),
  );
  routes.get(
    devices.list.path,
    defineHandler(devices.list)(({ var: { runtime, actor } }, { param }) =>
      listDevices(runtime, actor, param.workspaceId, runner.version),
    ),
  );
  routes.post(
    devices.refresh.path,
    defineHandler(devices.refresh)(({ var: { runtime, actor } }, { param }) =>
      refreshDevice(runtime, actor, param),
    ),
  );
  routes.delete(
    devices.disconnect.path,
    defineHandler(devices.disconnect)(({ var: { runtime, actor } }, { param }) =>
      disconnectDevice(runtime, actor, param),
    ),
  );
  routes.get(
    devices.readState.path,
    defineOpenHandler(devices.readState)(({ req, var: { runtime } }) =>
      readDeviceState(runtime, keyIn(req)),
    ),
  );
  routes.get(
    devices.connect.path,
    defineOpenHandler(devices.connect)(async (c) => {
      const device = await deviceOf(c.var.runtime, keyIn(c.req));
      if (!device) {
        c.header(DEVICE_HEADER, "gone");
        throw new Problem("unauthenticated");
      }
      if (c.req.header(RUNNER_VERSION_HEADER) !== runner.version) {
        return c.body(null, 426, { [RUNNER_VERSION_HEADER]: runner.version });
      }
      return openSocket(c, (socket) => {
        void sockets.hold(device, socket);
      });
    }),
  );
  // Whatever version someone asks for, there is only the current one.
  routes.get(`${RUNNER_PATH}/:file`, (c) =>
    c.body(c.req.param("file").endsWith(".tgz") ? runner.package : runner.program, 200, {
      "content-type": "application/octet-stream",
      "x-content-type-options": "nosniff",
      "cache-control": "no-store",
    }),
  );
  return routes;
}
