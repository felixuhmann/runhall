import { endpoints, uuid } from "@company/shared";
import type { PathParam } from "@company/shared";
import type { Context, Hono } from "hono";
import { z } from "zod";
import { readInbox } from "../modules/inbox/inbox.service.ts";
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

export function registerRoutes(app: Hono<AppEnv>, runtime: Runtime) {
  function signedIn<Path extends string, Input extends z.ZodType, Output extends z.ZodType>(
    endpoint: Endpoint<Path, Input, Output>,
    handle: (actor: Actor, call: Call<Path, Input>) => Promise<z.output<Output>>,
  ) {
    app.on(endpoint.method, endpoint.path, authenticate, async (c) =>
      c.json(await handle(c.get("actor"), await readCall(c, endpoint.input))),
    );
  }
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
  signedIn(endpoints.inbox, (actor, { params }) => readInbox(runtime, actor, params.workspaceId));
}
