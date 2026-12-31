import type { Contract } from "@company/shared";
import type { HttpBindings } from "@hono/node-server";
import type { Context, Handler, MiddlewareHandler } from "hono";
import { defineHandler as checked, defineMiddleware } from "hono/handler";
import type { z } from "zod";
import { Problem } from "../platform/problem.ts";
import type { Actor, Runtime } from "./runtime.ts";

export interface AppEnv {
  Bindings: HttpBindings;
  Variables: {
    runtime: Runtime;
    /** Whether the emails that one person can send to others are counted. */
    limitsEmails: boolean;
    /** Only after `authenticate`. */
    actor: Actor;
    sessionId: string;
  };
}

type Slot = "param" | "json";
/** What the contract has a schema for, already checked. */
type Given<C extends Contract> = {
  [Key in Slot as C[Key] extends z.ZodType ? Key : never]: z.output<Extract<C[Key], z.ZodType>>;
};
type Answer<C extends Contract> = C["response"] extends z.ZodType
  ? z.input<C["response"]>
  : Response;
type Handle<C extends Contract> = (
  c: Context<AppEnv>,
  given: Given<C>,
) => Answer<C> | Promise<Answer<C>>;
type Layer = MiddlewareHandler<AppEnv>;

/** Hono's own function. Its types also describe every answer for a client that we do not use. */
const check: <C extends Contract>(
  contract: C,
) => (...layers: [...Array<Layer>, Handle<C>]) => Handler<AppEnv> = checked;

/** Lets a request on when someone is signed in. Every address asks alone, so an unknown one is not found. */
export const authenticate = defineMiddleware<AppEnv>(async (c, next) => {
  const { auth, baseUrl } = c.var.runtime;
  // Cookies also travel from other sites on the same domain. Browsers name the sender of a change.
  if (c.req.method !== "GET" && c.req.header("origin") !== baseUrl) {
    throw new Problem("forbidden");
  }
  const { headers, response } = await auth.getSession({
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

/** For someone who is signed in. `limits` come after that and before the request is read. */
export const defineHandler =
  <C extends Contract>(contract: C, ...limits: Array<Layer>) =>
  (handle: Handle<C>) =>
    check(contract)(authenticate, ...limits, handle);

/** Also for someone who is not signed in. */
export const defineOpenHandler =
  <C extends Contract>(contract: C, ...limits: Array<Layer>) =>
  (handle: Handle<C>) =>
    check(contract)(...limits, handle);
