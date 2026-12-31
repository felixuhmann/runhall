import type { Contract } from "@company/shared";
import type { HttpBindings } from "@hono/node-server";
import type { Context, Handler, MiddlewareHandler } from "hono";
import { defineHandler as checked, defineMiddleware } from "hono/handler";
import type { z } from "zod";
import { checkAnswer } from "../platform/http/answer.ts";
import { Problem } from "../platform/problem.ts";
import type { Actor, Runtime } from "./runtime.ts";

export interface AppEnv {
  Bindings: HttpBindings;
  Variables: {
    runtime: Runtime;
    /** Whether anything is counted that someone can do only so often. */
    hasLimits: boolean;
    emailLimits: Record<"perSender" | "perRecipient", Layer>;
    /** Aborts when the server closes. */
    closing: AbortSignal;
    /** Only after `authenticate`. */
    actor: Actor;
    sessionId: string;
    /** Whom an email goes to, as its limit counts it. */
    recipient: string;
  };
}

type Slot = "param" | "json";
/** What the contract has a schema for, already checked. */
export type Given<C extends Contract> = {
  [Key in Slot as C[Key] extends z.ZodType ? Key : never]: z.output<Extract<C[Key], z.ZodType>>;
};
type Answer<C extends Contract> = C["response"] extends z.ZodType
  ? z.input<C["response"]>
  : Response;
type Handle<C extends Contract, A = Answer<C>> = (
  c: Context<AppEnv, string>,
  given: Given<C>,
) => A | Promise<A>;
export type Layer = MiddlewareHandler<AppEnv>;

type Respond = (answer: unknown, c: Context) => Response;
/** Hono's own function. Its types also describe every answer for a client that we do not use. */
const define: <C extends Contract, A = Answer<C>>(
  contract: Omit<C, "response"> & { response?: Respond | undefined },
) => (
  ...layers: [...Array<Layer>, Handle<C, A>]
) => Handler<AppEnv, string, object, Promise<Response>> = checked;

const check = <C extends Contract>({ response, ...contract }: C) =>
  define<C>({
    ...contract,
    response: response && ((answer, c) => c.json(checkAnswer(response, answer))),
  });

/** For a layer that needs a part of the request. It refuses what the handler after it would refuse. */
export function readRequest<C extends Contract>(
  { response: _, ...contract }: C,
  pick: (given: Given<C>) => string,
) {
  const read = define<C, Response>(contract)((_c, given) => new Response(pick(given)));
  return async (c: Context<AppEnv, string>) => (await read(c, () => Promise.resolve())).text();
}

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
