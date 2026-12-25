import { endpoints } from "@company/shared";
import type { Context, Hono, MiddlewareHandler } from "hono";
import { z } from "zod";
import { editInstallation, signUpsOn } from "../services/installation.ts";
import { acceptInvitation, previewInvitation, signUpInvited } from "../services/joining.ts";
import {
  changeRole,
  invite,
  listPeople,
  removeMember,
  revokeInvitation,
  sendPasswordReset,
  transferOwnership,
} from "../services/people.ts";
import { Problem } from "../services/problem.ts";
import type { Actor, Runtime } from "../services/runtime.ts";
import { createWorkspace, editWorkspace, me, readWorkspace } from "../services/workspaces.ts";
import type { AppEnv } from "./app.ts";

interface Endpoint<Path extends string, Input extends z.ZodType, Output extends z.ZodType> {
  method: string;
  path: Path;
  input: Input;
  output: Output;
}

type ParamName<Path extends string> = Path extends `${string}:${infer Name}/${infer Rest}`
  ? Name | ParamName<Rest>
  : Path extends `${string}:${infer Name}`
    ? Name
    : never;

interface Call<Path extends string, Input extends z.ZodType> {
  input: z.output<Input>;
  param: (name: ParamName<Path>) => string;
}

const id = z.uuid().toLowerCase();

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
  return {
    input: schema.type === "null" ? parse(schema, null) : await readBody(c, schema),
    param: (name) => {
      const value = id.safeParse(c.req.param(name));
      if (!value.success) {
        throw new Problem("not_found");
      }
      return value.data;
    },
  };
}

export function registerRoutes(
  app: Hono<AppEnv>,
  runtime: Runtime,
  authenticate: MiddlewareHandler<AppEnv>,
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
  ) {
    app.on(endpoint.method, endpoint.path, authenticate, async (c) =>
      c.json(await handle(c.get("actor"), await readCall(c, endpoint.input))),
    );
  }

  signedIn(endpoints.me, (actor) => me(runtime, actor));

  open(endpoints.signUpPolicy, async () => ({ signUps: await signUpsOn(runtime.database) }));
  signedIn(endpoints.editInstallation, (actor, { input }) =>
    editInstallation(runtime, actor, input),
  );

  signedIn(endpoints.createWorkspace, (actor, { input, param }) =>
    createWorkspace(runtime, actor, param("workspaceId"), input),
  );
  signedIn(endpoints.workspace, (actor, { param }) =>
    readWorkspace(runtime, actor, param("workspaceId")),
  );
  signedIn(endpoints.editWorkspace, (actor, { input, param }) =>
    editWorkspace(runtime, actor, param("workspaceId"), input),
  );
  signedIn(endpoints.transferOwnership, (actor, { input, param }) =>
    transferOwnership(runtime, actor, {
      workspaceId: param("workspaceId"),
      userId: input.userId,
    }),
  );

  signedIn(endpoints.people, (actor, { param }) =>
    listPeople(runtime, actor, param("workspaceId")),
  );
  signedIn(endpoints.changeRole, (actor, { input, param }) =>
    changeRole(
      runtime,
      actor,
      { workspaceId: param("workspaceId"), userId: param("userId") },
      input.role,
    ),
  );
  signedIn(endpoints.removeMember, (actor, { param }) =>
    removeMember(runtime, actor, {
      workspaceId: param("workspaceId"),
      userId: param("userId"),
    }),
  );
  signedIn(endpoints.sendPasswordReset, (actor, { param }) =>
    sendPasswordReset(runtime, actor, {
      workspaceId: param("workspaceId"),
      userId: param("userId"),
    }),
  );
  signedIn(endpoints.invite, (actor, { input, param }) =>
    invite(runtime, actor, param("workspaceId"), input),
  );
  signedIn(endpoints.revokeInvitation, (actor, { param }) =>
    revokeInvitation(runtime, actor, param("workspaceId"), param("invitationId")),
  );

  open(endpoints.previewInvitation, ({ input }) => previewInvitation(runtime, input));
  open(endpoints.signUpInvited, ({ input }) => signUpInvited(runtime, input));
  signedIn(endpoints.acceptInvitation, (actor, { input }) =>
    acceptInvitation(runtime, actor, input),
  );
}
