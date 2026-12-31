import {
  DEVICE_HEADER,
  DEVICE_REQUEST_MINUTES,
  endpoints,
  RUNNER_PATH,
  RUNNER_VERSION_HEADER,
  uuid,
} from "@company/shared";
import type { PathParam } from "@company/shared";
import { upgradeWebSocket } from "@hono/node-server";
import type { Context, Hono, MiddlewareHandler } from "hono";
import { rateLimiter } from "hono-rate-limiter";
import { streamSSE } from "hono/streaming";
import { WebSocket } from "ws";
import { z } from "zod";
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
} from "../modules/devices/devices.service.ts";
import type { RunnerFiles } from "../modules/devices/devices.service.ts";
import { readPlanUsage } from "../modules/devices/plan-usage.service.ts";
import type { deviceSockets } from "../modules/devices/sockets.routes.ts";
import { readInbox } from "../modules/inbox/inbox.service.ts";
import { healthOf } from "../modules/routines/clock.service.ts";
import {
  listAgentRoutines,
  listRoutines,
  readHistory,
  readRoutine,
} from "../modules/routines/overview.service.ts";
import {
  changeRoutine,
  deleteRoutine,
  markRoutineRead,
  startRoutine,
} from "../modules/routines/routines.service.ts";
import { Problem } from "../platform/problem.ts";
import { authenticate } from "./handler.ts";
import type { AppEnv } from "./handler.ts";
import type { Actor, Runtime } from "./runtime.ts";

interface Endpoint<Path extends string, Input extends z.ZodType, Output extends z.ZodType> {
  method: string;
  path: Path;
  input: Input;
  output: Output;
}

interface Call<Path extends string, Input extends z.ZodType> {
  input: z.output<Input>;
  /** What the names in the path stand for, already checked. */
  params: Record<PathParam<Path>, string>;
  /** Aborts when the caller hangs up. */
  signal: AbortSignal;
}

const countingNumber = z.string().regex(/^[1-9]\d{0,8}$/u);
/** The names in a path that stand for a counting number. All others stand for an ID. */
const numbers = new Set(["revision", "position", "number"]);
/** The service knows which names there are. */
const names = new Set(["tool", "commandId"]);
const schemaOf = (param: string) =>
  numbers.has(param) ? countingNumber : names.has(param) ? z.string() : uuid;

function parse<S extends z.ZodType>(schema: S, value: unknown): z.output<S> {
  const { data, error } = schema.safeParse(value);
  if (error) {
    throw new Problem("invalid");
  }
  return data;
}

/** A browser cannot send this content type across origins without asking first. */
async function readBody<S extends z.ZodType>(c: Context<AppEnv>, schema: S): Promise<z.output<S>> {
  if (!c.req.header("content-type")?.startsWith("application/json")) {
    throw new Problem("invalid");
  }
  const text = await c.req.text();
  try {
    return parse(schema, JSON.parse(text));
  } catch {
    throw new Problem("invalid");
  }
}

async function readCall<Path extends string, Input extends z.ZodType>(
  c: Context<AppEnv>,
  schema: Input,
): Promise<Call<Path, Input>> {
  const input = schema.type === "null" ? parse(schema, null) : await readBody(c, schema);
  const params: Record<string, string> = Object.fromEntries(
    Object.entries(c.req.param()).map(([name, value]) => {
      const { data, error } = schemaOf(name).safeParse(value);
      if (error) {
        throw new Problem("not_found");
      }
      return [name, data];
    }),
  );
  return { input, params, signal: c.req.raw.signal };
}

/** Instead of a session. It never stands in an address, which servers write into their logs. */
function deviceKey(c: Context<AppEnv>): string {
  const [, key] = /^Bearer (\S+)$/u.exec(c.req.header("authorization") ?? "") ?? [];
  if (!key) {
    throw new Problem("unauthenticated");
  }
  return key;
}

interface Guards {
  /** Caps the computers that one address can ask to connect. Counts are kept in this process. */
  rateLimit: boolean;
  clientAddress: (c: Context<AppEnv>) => string;
  runner: RunnerFiles;
  sockets: ReturnType<typeof deviceSockets>;
}

export function registerRoutes(
  app: Hono<AppEnv>,
  runtime: Runtime,
  { rateLimit, clientAddress, runner, sockets }: Guards,
) {
  function open<Path extends string, Input extends z.ZodType, Output extends z.ZodType>(
    endpoint: Endpoint<Path, Input, Output>,
    handle: (call: Call<Path, Input>) => Promise<z.output<Output>>,
  ) {
    app.on(endpoint.method, endpoint.path, async (c) =>
      c.json(await handle(await readCall(c, endpoint.input))),
    );
  }

  function signedIn<Path extends string, Input extends z.ZodType, Output extends z.ZodType>(
    endpoint: Endpoint<Path, Input, Output>,
    handle: (actor: Actor, call: Call<Path, Input>) => Promise<z.output<Output>>,
    ...limits: Array<MiddlewareHandler<AppEnv>>
  ) {
    app.on(endpoint.method, endpoint.path, authenticate, ...limits, async (c) =>
      c.json(await handle(c.get("actor"), await readCall(c, endpoint.input))),
    );
  }
  signedIn(endpoints.planUsage, (actor, { input, params }) =>
    readPlanUsage(runtime, actor, params.workspaceId, input.period),
  );
  signedIn(endpoints.agentRoutines, (actor, { params }) =>
    listAgentRoutines(runtime, actor, params),
  );
  signedIn(endpoints.routines, (actor, { params }) => listRoutines(runtime, actor, params));
  signedIn(endpoints.routineHistory, (actor, { input, params }) =>
    readHistory(runtime, actor, params, input),
  );
  signedIn(endpoints.routine, (actor, { params }) => readRoutine(runtime, actor, params));
  signedIn(endpoints.changeRoutine, (actor, { input, params }) =>
    changeRoutine(runtime, actor, params, input.change),
  );
  signedIn(endpoints.startRoutine, (actor, { input, params }) =>
    startRoutine(runtime, actor, params, input.runId),
  );
  signedIn(endpoints.deleteRoutine, (actor, { params }) => deleteRoutine(runtime, actor, params));
  signedIn(endpoints.readRoutineNews, (actor, { input, params }) =>
    markRoutineRead(runtime, actor, params, input),
  );
  open(endpoints.health, healthOf(runtime.database));
  signedIn(endpoints.inbox, (actor, { params }) => readInbox(runtime, actor, params.workspaceId));
  app.use(
    endpoints.requestDevice.path,
    rateLimiter<AppEnv>({
      windowMs: DEVICE_REQUEST_MINUTES * 60 * 1000,
      limit: 10,
      keyGenerator: clientAddress,
      skip: () => !rateLimit,
      handler: () => {
        throw new Problem("too_many_requests");
      },
    }),
  );
  open(endpoints.requestDevice, ({ input }) => requestDevice(runtime, input));
  signedIn(endpoints.deviceRequest, (_, { params }) =>
    readDeviceRequest(runtime, params.requestId),
  );
  signedIn(endpoints.refuseDevice, (_, { params }) => refuseDevice(runtime, params.requestId));
  signedIn(endpoints.allowDevice, (actor, { input, params }) =>
    allowDevice(runtime, actor, params.workspaceId, input),
  );
  signedIn(endpoints.devices, (actor, { params }) =>
    listDevices(runtime, actor, params.workspaceId, runner.version),
  );
  signedIn(endpoints.refreshDevice, (actor, { params }) => refreshDevice(runtime, actor, params));
  signedIn(endpoints.disconnectDevice, (actor, { params }) =>
    disconnectDevice(runtime, actor, params),
  );
  app.get(endpoints.deviceState.path, async (c) =>
    c.json(await readDeviceState(runtime, deviceKey(c))),
  );
  app.get(endpoints.deviceConnection.path, async (c, next) => {
    const device = await deviceOf(runtime, deviceKey(c));
    if (!device) {
      c.header(DEVICE_HEADER, "gone");
      throw new Problem("unauthenticated");
    }
    if (c.req.header(RUNNER_VERSION_HEADER) !== runner.version) {
      return c.body(null, 426, { [RUNNER_VERSION_HEADER]: runner.version });
    }
    return upgradeWebSocket(() => ({
      onOpen: (_, socket) => {
        void sockets.hold(device, z.instanceof(WebSocket).parse(socket.raw));
      },
    }))(c, next);
  });
  // Whatever version someone asks for, there is only the current one.
  app.get(`${RUNNER_PATH}/:file`, (c) =>
    c.body(c.req.param("file").endsWith(".tgz") ? runner.package : runner.program, 200, {
      "content-type": "application/octet-stream",
      "x-content-type-options": "nosniff",
      "cache-control": "no-store",
    }),
  );
}
