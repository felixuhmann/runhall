import { endpoints } from "@company/shared";
import type { Context, Hono, MiddlewareHandler } from "hono";
import { streamSSE } from "hono/streaming";
import { rateLimiter } from "hono-rate-limiter";
import { z } from "zod";
import {
  ask,
  followConversation,
  listConversations,
  readConversation,
  readStepResults,
  say,
  stopRun,
} from "../services/ask.ts";
import { logFailure } from "../services/failure-log.ts";
import { editInstallation, signUpsOn } from "../services/installation.ts";
import { acceptInvitation, previewInvitation, signUpInvited } from "../services/joining.ts";
import {
  addModel,
  listModels,
  listOffered,
  removeModel,
  pickAskModel,
  removeConnection,
  saveConnection,
  setBudget,
} from "../services/models.ts";
import {
  createPage,
  listPages,
  listRevisions,
  listTrash,
  movePage,
  readPage,
  readRevision,
  restorePage,
  savePage,
  searchPages,
  setPageAccess,
  trashPage,
} from "../services/pages.ts";
import {
  changeRole,
  invite,
  listPeople,
  removeMember,
  resendInvitation,
  revokeInvitation,
  sendPasswordReset,
  transferOwnership,
} from "../services/people.ts";
import { isProblem, Problem } from "../services/problem.ts";
import { deleteReadRole, saveReadRole } from "../services/read-roles.ts";
import type { Actor, Runtime } from "../services/runtime.ts";
import {
  createWorkspace,
  deleteWorkspace,
  editWorkspace,
  me,
  readWorkspace,
} from "../services/workspaces.ts";
import { complete, rewrite } from "../services/writing.ts";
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
  /** An ID in the path. */
  param: (name: ParamName<Path>) => string;
  /** A counting number in the path. */
  number: (name: ParamName<Path>) => number;
  /** Aborts when the caller hangs up. */
  signal: AbortSignal;
}

const id = z.uuid().toLowerCase();
const countingNumber = z
  .string()
  .regex(/^[1-9]\d{0,8}$/u)
  .transform(Number);

const pageIn = (param: (name: "workspaceId" | "pageId") => string) => ({
  workspaceId: param("workspaceId"),
  pageId: param("pageId"),
});

const conversationIn = (param: (name: "workspaceId" | "conversationId") => string) => ({
  workspaceId: param("workspaceId"),
  conversationId: param("conversationId"),
});

const connectionIn = (param: (name: "workspaceId" | "connectionId") => string) => ({
  workspaceId: param("workspaceId"),
  connectionId: param("connectionId"),
});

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
  const read = <Value extends z.ZodType>(name: string, value: Value): z.output<Value> => {
    const { data, error } = value.safeParse(c.req.param(name));
    if (error) {
      throw new Problem("not_found");
    }
    return data;
  };
  return {
    input: schema.type === "null" ? parse(schema, null) : await readBody(c, schema),
    param: (name) => read(name, id),
    number: (name) => read(name, countingNumber),
    signal: c.req.raw.signal,
  };
}

interface Guards {
  authenticate: MiddlewareHandler<AppEnv>;
  /** For streams, which outlive the check at their start. */
  isSignedIn: (c: Context<AppEnv>) => Promise<boolean>;
  /** Caps the emails one person can send to others. Counts are kept in this process. */
  limitEmails: boolean;
  closing: AbortSignal;
}

export function registerRoutes(
  app: Hono<AppEnv>,
  runtime: Runtime,
  { authenticate, isSignedIn, limitEmails, closing }: Guards,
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

  const emailLimit = (limit: number, keyOf: (c: Context<AppEnv>) => Promise<string> | string) =>
    rateLimiter<AppEnv>({
      windowMs: 60 * 60 * 1000,
      limit,
      keyGenerator: keyOf,
      skip: () => !limitEmails,
      skipFailedRequests: true,
      handler: () => {
        throw new Problem("too_many_emails");
      },
    });
  const perSender = emailLimit(30, (c) => c.get("actor").id);

  /** For a request that emails someone else. `recipient` names that person in any stable way. */
  function emailing<Path extends string, Input extends z.ZodType, Output extends z.ZodType>(
    endpoint: Endpoint<Path, Input, Output>,
    recipient: (call: Call<Path, Input>) => string,
    handle: (actor: Actor, call: Call<Path, Input>) => Promise<z.output<Output>>,
  ) {
    const perRecipient = emailLimit(
      5,
      async (c) => c.get("actor").id + " " + recipient(await readCall(c, endpoint.input)),
    );
    signedIn(endpoint, handle, perSender, perRecipient);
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
  signedIn(endpoints.deleteWorkspace, (actor, { param }) =>
    deleteWorkspace(runtime, actor, param("workspaceId")),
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
  emailing(
    endpoints.sendPasswordReset,
    ({ param }) => param("userId"),
    (actor, { param }) =>
      sendPasswordReset(runtime, actor, {
        workspaceId: param("workspaceId"),
        userId: param("userId"),
      }),
  );
  emailing(
    endpoints.invite,
    ({ input }) => input.email,
    (actor, { input, param }) => invite(runtime, actor, param("workspaceId"), input),
  );
  emailing(
    endpoints.resendInvitation,
    ({ param }) => param("invitationId"),
    (actor, { param }) =>
      resendInvitation(runtime, actor, param("workspaceId"), param("invitationId")),
  );
  signedIn(endpoints.revokeInvitation, (actor, { param }) =>
    revokeInvitation(runtime, actor, param("workspaceId"), param("invitationId")),
  );

  signedIn(endpoints.saveReadRole, (actor, { input, param }) =>
    saveReadRole(
      runtime,
      actor,
      { workspaceId: param("workspaceId"), roleId: param("roleId") },
      input,
    ),
  );
  signedIn(endpoints.deleteReadRole, (actor, { param }) =>
    deleteReadRole(runtime, actor, {
      workspaceId: param("workspaceId"),
      roleId: param("roleId"),
    }),
  );

  signedIn(endpoints.pages, (actor, { param }) => listPages(runtime, actor, param("workspaceId")));
  signedIn(endpoints.createPage, (actor, { input, param }) =>
    createPage(runtime, actor, param("workspaceId"), input),
  );
  signedIn(endpoints.page, (actor, { param }) => readPage(runtime, actor, pageIn(param)));
  signedIn(endpoints.movePage, (actor, { input, param }) =>
    movePage(runtime, actor, pageIn(param), input),
  );
  signedIn(endpoints.savePage, (actor, { input, param }) =>
    savePage(runtime, actor, pageIn(param), input),
  );
  signedIn(endpoints.setPageAccess, (actor, { input, param }) =>
    setPageAccess(runtime, actor, pageIn(param), input),
  );
  signedIn(endpoints.trashPage, (actor, { param }) => trashPage(runtime, actor, pageIn(param)));
  signedIn(endpoints.restorePage, (actor, { param }) => restorePage(runtime, actor, pageIn(param)));
  signedIn(endpoints.trash, (actor, { param }) => listTrash(runtime, actor, param("workspaceId")));
  signedIn(endpoints.pageRevisions, (actor, { param }) =>
    listRevisions(runtime, actor, pageIn(param)),
  );
  signedIn(endpoints.pageRevision, (actor, { number, param }) =>
    readRevision(runtime, actor, pageIn(param), number("revision")),
  );
  signedIn(endpoints.completeText, (actor, { input, param, signal }) =>
    complete(
      runtime,
      actor,
      { ...pageIn(param), signal: AbortSignal.any([closing, signal]) },
      input,
    ),
  );
  signedIn(endpoints.rewriteText, (actor, { input, param, signal }) =>
    rewrite(
      runtime,
      actor,
      { ...pageIn(param), signal: AbortSignal.any([closing, signal]) },
      input,
    ),
  );
  signedIn(endpoints.searchPages, (actor, { input, param }) =>
    searchPages(runtime, actor, param("workspaceId"), input.query),
  );

  signedIn(endpoints.conversations, (actor, { input, param }) =>
    listConversations(runtime, actor, param("workspaceId"), input),
  );
  signedIn(endpoints.ask, (actor, { input, param }) =>
    ask(runtime, actor, conversationIn(param), input),
  );
  signedIn(endpoints.conversation, (actor, { param }) =>
    readConversation(runtime, actor, conversationIn(param)),
  );
  signedIn(endpoints.stepResults, (actor, { number, param }) =>
    readStepResults(runtime, actor, conversationIn(param), number("position")),
  );
  signedIn(endpoints.say, (actor, { input, param }) =>
    say(runtime, actor, conversationIn(param), input),
  );
  signedIn(endpoints.stopRun, (actor, { input, param }) =>
    stopRun(runtime, actor, conversationIn(param), input),
  );
  const { conversationStream } = endpoints;
  app.on(conversationStream.method, conversationStream.path, authenticate, async (c) => {
    const { param } = await readCall<typeof conversationStream.path, z.ZodNull>(
      c,
      conversationStream.input,
    );
    const gone = new AbortController();
    const updates = followConversation(runtime, c.get("actor"), conversationIn(param), {
      after: countingNumber.safeParse(c.req.header("last-event-id")).data ?? 0,
      signal: AbortSignal.any([closing, gone.signal]),
    });
    // The first look decides whether there is a stream or a normal failure.
    let update = await updates.next();
    // Asks reverse proxies such as nginx to pass each event on at once.
    c.header("x-accel-buffering", "no");
    return streamSSE(c, async (stream) => {
      stream.onAbort(() => {
        gone.abort();
      });
      try {
        for (; !update.done; update = await updates.next()) {
          if (!(await isSignedIn(c))) {
            return;
          }
          const { position, conversation } = update.value;
          await stream.writeSSE({ id: String(position), data: JSON.stringify(conversation) });
        }
      } catch (error) {
        if (!(error instanceof Error && isProblem(error))) {
          logFailure("Following a conversation failed", error);
        }
      }
    });
  });

  signedIn(endpoints.modelSettings, (actor, { param }) =>
    listModels(runtime, actor, param("workspaceId")),
  );
  signedIn(endpoints.saveConnection, (actor, { input, param }) =>
    saveConnection(runtime, actor, connectionIn(param), input),
  );
  signedIn(endpoints.removeConnection, (actor, { param }) =>
    removeConnection(runtime, actor, connectionIn(param)),
  );
  signedIn(endpoints.offeredModels, (actor, { param }) =>
    listOffered(runtime, actor, connectionIn(param)),
  );
  signedIn(endpoints.addModel, (actor, { input, param }) =>
    addModel(runtime, actor, connectionIn(param), input.name),
  );
  signedIn(endpoints.removeModel, (actor, { input, param }) =>
    removeModel(runtime, actor, connectionIn(param), input.name),
  );
  signedIn(endpoints.setAskModel, (actor, { input, param }) =>
    pickAskModel(runtime, actor, param("workspaceId"), input),
  );
  signedIn(endpoints.setBudget, (actor, { input, param }) =>
    setBudget(runtime, actor, param("workspaceId"), input.budget),
  );

  open(endpoints.previewInvitation, ({ input }) => previewInvitation(runtime, input));
  open(endpoints.signUpInvited, ({ input }) => signUpInvited(runtime, input));
  signedIn(endpoints.acceptInvitation, (actor, { input }) =>
    acceptInvitation(runtime, actor, input),
  );
}
