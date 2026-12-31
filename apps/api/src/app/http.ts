import { SKILL_MEGABYTES, FILE_SIZE_LIMIT } from "@company/shared";
import type { ProblemCode } from "@company/shared";
import type { HttpBindings } from "@hono/node-server";
import { getConnInfo } from "@hono/node-server/conninfo";
import { Hono } from "hono";
import type { Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { defineMiddleware } from "hono/handler";
import { purgeHourly } from "../database/purge.ts";
import { CLIENT_ADDRESS_HEADER } from "../modules/accounts/auth.service.ts";
import type { RunnerFiles } from "../modules/devices/devices.service.ts";
import { deviceSockets } from "../modules/devices/sockets.routes.ts";
import { onError } from "../platform/http/errors.ts";
import { Problem } from "../platform/problem.ts";
import { closeRuntime, createRuntime } from "./create-runtime.ts";
import type { RuntimeOptions } from "./create-runtime.ts";
import { registerRoutes } from "./routes.ts";
import type { Actor } from "./runtime.ts";

export interface AppEnv {
  Bindings: HttpBindings;
  Variables: { actor: Actor; sessionId: string };
}

export interface AppOptions extends RuntimeOptions {
  /** The header a trusted proxy sets to the client's address. Leave it out without a proxy. */
  clientIpHeader?: string | undefined;
  runner: RunnerFiles;
}

/** Fits the longest page a browser can send, with three bytes for each character. */
const MAX_BODY = 512 * 1024;
/** Fits the largest folder of a skill in Base64. */
const MAX_SKILL_BODY = 28 * 1024 * 1024;
const SKILL_PATH = /^\/api\/workspaces\/[^/]+\/(?:skills|skill-sources|recordings)\//u;
const FILE_PATH = /^\/api\/workspaces\/[^/]+\/files\/[^/]+$/u;

const limitTo = (maxSize: number, code: ProblemCode) =>
  bodyLimit({
    maxSize,
    onError: () => {
      throw new Problem(code);
    },
  });
const limitBody = limitTo(MAX_BODY, "invalid");
const limitFile = limitTo(FILE_SIZE_LIMIT, "file_too_large");

export function createApp({ clientIpHeader, runner, ...options }: AppOptions) {
  const runtime = createRuntime(options);
  const app = new Hono<AppEnv>();
  app.onError(onError);
  app.notFound(() => {
    throw new Problem("not_found");
  });
  const limitSkill = bodyLimit({
    maxSize: MAX_SKILL_BODY,
    onError: () => {
      throw new Problem("skill_refused", {
        detail: `These files are larger than ${SKILL_MEGABYTES} MB together.`,
      });
    },
  });
  app.use((c, next) => {
    const { path } = c.req;
    const limit = FILE_PATH.test(path) ? limitFile : SKILL_PATH.test(path) ? limitSkill : limitBody;
    return limit(c, next);
  });

  const clientAddress = (c: Context<AppEnv>) =>
    clientIpHeader ? c.req.header(clientIpHeader) : getConnInfo(c).remote.address;

  app.on(["GET", "POST"], "/api/auth/*", (c) => {
    const headers = new Headers(c.req.raw.headers);
    headers.set(CLIENT_ADDRESS_HEADER, clientAddress(c) ?? "");
    return runtime.auth.handler(new Request(c.req.raw, { headers }));
  });

  const authenticate = defineMiddleware<AppEnv>(async (c, next) => {
    // Cookies also travel from other sites on the same domain. Browsers name the sender of a change.
    if (c.req.method !== "GET" && c.req.header("origin") !== options.baseUrl) {
      throw new Problem("forbidden");
    }
    const { headers, response } = await runtime.auth.getSession({
      headers: c.req.raw.headers,
      returnHeaders: true,
    });
    if (!response) {
      throw new Problem("unauthenticated");
    }
    c.set("actor", response.user);
    c.set("sessionId", response.session.id);
    for (const cookie of headers.getSetCookie()) {
      c.header("set-cookie", cookie, { append: true });
    }
    await next();
  });

  const streams = new AbortController();
  const sockets = deviceSockets(runtime);
  registerRoutes(app, runtime, {
    authenticate,
    isSignedIn: async (c) => {
      const session = await runtime.auth.getSession({
        headers: c.req.raw.headers,
        query: { disableRefresh: true },
      });
      return session !== null;
    },
    rateLimit: options.rateLimit,
    clientAddress: (c) => clientAddress(c) ?? "",
    runner,
    sockets,
    closing: streams.signal,
  });
  return {
    app,
    /** Lets the server close. Browsers and computers connect again on their own. */
    endStreams: () => {
      streams.abort();
      void sockets.stop();
    },
    startJobs: () => purgeHourly(runtime.database),
    close: async () => {
      await sockets.stop();
      await closeRuntime(runtime);
    },
  };
}
