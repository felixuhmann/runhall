import { endpoints, uuid } from "@company/shared";
import type { PathParam } from "@company/shared";
import type { Context, Hono } from "hono";
import type { z } from "zod";
import { readInbox } from "../modules/inbox/inbox.service.ts";
import {
  listAgentRoutines,
  listRoutines,
  readHistory,
  readRoutine,
} from "../modules/routines/overview.service.ts";
import {
  changeRoutine,
  markRoutineRead,
  startRoutine,
} from "../modules/routines/routines.service.ts";
import {
  listTrashedRoutines,
  restoreRoutine,
  trashRoutine,
} from "../modules/routines/trash.service.ts";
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
}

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
      const { data, error } = uuid.safeParse(value);
      if (error) {
        throw new Problem("not_found");
      }
      return [name, data];
    }),
  );
  return { input, params };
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
  signedIn(endpoints.trashedRoutines, (actor, { params }) =>
    listTrashedRoutines(runtime, actor, params),
  );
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
  signedIn(endpoints.trashRoutine, (actor, { params }) => trashRoutine(runtime, actor, params));
  signedIn(endpoints.restoreRoutine, (actor, { params }) => restoreRoutine(runtime, actor, params));
  signedIn(endpoints.readRoutineNews, (actor, { input, params }) =>
    markRoutineRead(runtime, actor, params, input),
  );
  signedIn(endpoints.inbox, (actor, { params }) => readInbox(runtime, actor, params.workspaceId));
}
