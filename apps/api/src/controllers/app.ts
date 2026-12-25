import type { HttpBindings } from "@hono/node-server";
import { getConnInfo } from "@hono/node-server/conninfo";
import { Hono } from "hono";
import type { Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { createMiddleware } from "hono/factory";
import { CLIENT_ADDRESS_HEADER } from "../services/auth.ts";
import { Problem } from "../services/problem.ts";
import { createRuntime } from "../services/runtime.ts";
import type { Actor, RuntimeOptions } from "../services/runtime.ts";
import { onError } from "./failures.ts";
import { registerRoutes } from "./routes.ts";

export interface AppEnv {
  Bindings: HttpBindings;
  Variables: { actor: Actor };
}

export interface AppOptions extends RuntimeOptions {
  /** The header a trusted proxy sets to the client's address. Leave it out without a proxy. */
  clientIpHeader?: string | undefined;
}

const MAX_BODY = 64 * 1024;

export function createApp({ clientIpHeader, ...options }: AppOptions) {
  const runtime = createRuntime(options);
  const app = new Hono<AppEnv>();
  app.onError(onError);
  app.notFound(() => {
    throw new Problem("not_found");
  });
  app.use(
    bodyLimit({
      maxSize: MAX_BODY,
      onError: () => {
        throw new Problem("invalid");
      },
    }),
  );

  const clientAddress = (c: Context<AppEnv>) =>
    clientIpHeader ? c.req.header(clientIpHeader) : getConnInfo(c).remote.address;

  app.on(["GET", "POST"], "/api/auth/*", (c) => {
    const headers = new Headers(c.req.raw.headers);
    headers.set(CLIENT_ADDRESS_HEADER, clientAddress(c) ?? "");
    return runtime.auth.handler(new Request(c.req.raw, { headers }));
  });

  const authenticate = createMiddleware<AppEnv>(async (c, next) => {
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
    for (const cookie of headers.getSetCookie()) {
      c.header("set-cookie", cookie, { append: true });
    }
    await next();
  });

  registerRoutes(app, runtime, { authenticate, limitEmails: options.rateLimit });
  return { app, close: () => runtime.database.close() };
}
