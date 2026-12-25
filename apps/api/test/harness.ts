import { randomInt, randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { connect } from "@company/db";
import type { Transaction } from "@company/db";
import { endpoints, isUnderWay } from "@company/shared";
import type {
  Conversation,
  MemberRole,
  PageAccessInput,
  ProblemCode,
  RunStatus,
} from "@company/shared";
import { afterAll, expect, vi } from "vite-plus/test";
import { z } from "zod";
import { createApp } from "../src/controllers/app.ts";
import type { AppOptions } from "../src/controllers/app.ts";
import { startWorker } from "../src/controllers/worker.ts";
import { readEnv } from "../src/infra/env.ts";
import { runtimeOptions } from "../src/infra/options.ts";
import { startModelServer } from "./model-server.ts";

// Vitest replaces BASE_URL with its own value.
export const env = readEnv({
  ...process.env,
  BASE_URL: "http://runhall.test",
  NODE_ENV: "development",
});
export const { MAILPIT_URL, UNCLAIMED_DATABASE_URL } = z
  .object({ MAILPIT_URL: z.url(), UNCLAIMED_DATABASE_URL: z.url() })
  .parse(process.env);

export const modelServer = await startModelServer();
afterAll(modelServer.close);

const options = {
  ...runtimeOptions(env),
  privateModelOrigins: [modelServer.origin],
  answerDelay: 0,
};

export function startApp(overrides: Partial<AppOptions> = {}) {
  const { app, close } = createApp({ ...options, ...overrides });
  afterAll(close);
  return app;
}

export async function work(overrides: Partial<AppOptions> = {}) {
  afterAll(await startWorker({ ...options, ...overrides }));
}

/** Only for reading what the API stored. Tests change state through the API. */
export const db = connect(env.DATABASE_URL);
afterAll(() => db.$disconnect());

const app = startApp();

interface Endpoint<Input extends z.ZodType, Output extends z.ZodType> {
  method: string;
  path: string;
  input: Input;
  output: Output;
}
type Params = Record<string, string>;

function fill(path: string, params: Params) {
  return path.replaceAll(/:(\w+)/gu, (_, name: string) => {
    const value = params[name];
    if (!value) {
      throw new Error("Add a value for :" + name + " in " + path);
    }
    return value;
  });
}

const newAddress = () => ["10", randomInt(256), randomInt(256), randomInt(1, 255)].join(".");

/** One browser with its own cookies and network address. */
export function browser(target = app, address = newAddress()) {
  const cookies = new Map<string, string>();

  async function send(
    method: string,
    path: string,
    body: unknown = null,
    headers: Record<string, string> = {},
  ) {
    const response = await target.request(
      env.BASE_URL + path,
      {
        method,
        headers: {
          origin: env.BASE_URL,
          cookie: [...cookies].map((pair) => pair.join("=")).join("; "),
          ...(body === null ? null : { "content-type": "application/json" }),
          ...headers,
        },
        body: body === null ? null : JSON.stringify(body),
      },
      { incoming: { socket: { remoteAddress: address } } },
    );
    for (const cookie of response.headers.getSetCookie()) {
      const [name = "", value = ""] = (cookie.split(";")[0] ?? "").split(/=(.*)/su);
      if (value) {
        cookies.set(name, value);
      } else {
        cookies.delete(name);
      }
    }
    return response;
  }

  const call = <Input extends z.ZodType, Output extends z.ZodType>(
    endpoint: Endpoint<Input, Output>,
    params: Params,
    input: z.input<Input>,
  ) => send(endpoint.method, fill(endpoint.path, params), input);

  return {
    send,
    call,
    /** Expects success and returns the parsed answer. */
    ask: async <Input extends z.ZodType, Output extends z.ZodType>(
      endpoint: Endpoint<Input, Output>,
      params: Params,
      input: z.input<Input>,
    ): Promise<z.output<Output>> => {
      const response = await call(endpoint, params, input);
      if (response.status !== 200) {
        throw new Error(endpoint.path + " " + response.status + " " + (await response.text()));
      }
      return endpoint.output.parse(await response.json());
    },
  };
}

export const newEmail = () => randomUUID() + "@example.test";
export const PASSWORD = "correct horse battery";

export const signUp = (visitor: ReturnType<typeof browser>, email: string, name = "Person") =>
  visitor.send("POST", "/api/auth/sign-up/email", { name, email, password: PASSWORD });

export const verify = (token: string, target = app) =>
  browser(target).send("GET", "/api/auth/verify-email?token=" + token);

/** Signs up, confirms the address from the email and signs in, all in a new browser. */
export async function person(name = "Person", target = app) {
  const visitor = browser(target);
  const email = newEmail();
  const statuses = [
    await signUp(visitor, email, name),
    await verify(await tokenFor(email, VERIFY_PATH), target),
    await visitor.send("POST", "/api/auth/sign-in/email", { email, password: PASSWORD }),
  ].map(({ status }) => status);
  if (statuses.some((status) => status !== 200)) {
    throw new Error("Signing up, confirming and signing in answered " + statuses.join(", "));
  }
  const { user } = await visitor.ask(endpoints.me, {}, null);
  return { ...visitor, ...user };
}
export type Person = Awaited<ReturnType<typeof person>>;

export async function found(owner: Person, name = "Forma") {
  const { id } = await owner.ask(
    endpoints.createWorkspace,
    { workspaceId: randomUUID() },
    { name, timeZone: "UTC" },
  );
  return id;
}

const searchResult = z.object({ messages: z.array(z.object({ ID: z.string() })) });
const message = z.object({ Subject: z.string(), Text: z.string() });

async function mailpit<S extends z.ZodType>(path: string, schema: S): Promise<z.output<S>> {
  const response = await fetch(MAILPIT_URL + "/api/v1/" + path);
  return schema.parse(await response.json());
}

/** Every email to an address, newest first. */
export async function mailTo(email: string) {
  const query = encodeURIComponent('to:"' + email + '"');
  const { messages } = await mailpit("search?query=" + query, searchResult);
  return Promise.all(messages.map(({ ID }) => mailpit("message/" + ID, message)));
}

/** Waits for an email that contains this path and returns the token that follows it. */
export function tokenFor(email: string, path: string): Promise<string> {
  const link = env.BASE_URL + path;
  return vi.waitFor(
    async () => {
      for (const { Text } of await mailTo(email)) {
        if (Text.includes(link)) {
          return Text.slice(Text.indexOf(link) + link.length).split(/[\s&]/u, 1)[0] ?? "";
        }
      }
      throw new Error("No email to " + email + " with " + path);
    },
    { timeout: 10_000 },
  );
}

export const RESET_PATH = "/reset-password?token=";
export const VERIFY_PATH = "/verify-email?token=";

export const invite = (
  inviter: Person,
  workspaceId: string,
  email: string,
  role: MemberRole = "member",
) => inviter.ask(endpoints.invite, { workspaceId }, { email, role });

export async function inviteToken(
  inviter: Person,
  workspaceId: string,
  email: string,
  role: MemberRole = "member",
) {
  await invite(inviter, workspaceId, email, role);
  return tokenFor(email, "/join/" + workspaceId + "/");
}

/** Brings someone in the way a teammate joins, by email. */
export async function join(
  inviter: Person,
  workspaceId: string,
  newcomer: Person,
  role: MemberRole = "member",
) {
  const token = await inviteToken(inviter, workspaceId, newcomer.email, role);
  await newcomer.ask(endpoints.acceptInvitation, {}, { workspaceId, token });
}

/** Adds a page and returns it. It is open to everyone unless `access` says otherwise. */
export const addPage = (
  author: Person,
  workspaceId: string,
  input: {
    title?: string;
    body?: string;
    parentId?: string | null;
    access?: PageAccessInput;
  } = {},
) =>
  author.ask(
    endpoints.createPage,
    { workspaceId },
    { title: "Pay", body: "Salaries", parentId: null, access: { kind: "everyone" }, ...input },
  );

export async function connectModels(
  owner: Person,
  workspaceId: string,
  {
    connectionId = randomUUID(),
    models = ["works"],
    ...input
  }: { connectionId?: string; models?: Array<string> } & Partial<
    z.input<typeof endpoints.saveConnection.input>
  > = {},
) {
  const target = { workspaceId, connectionId };
  const results = [
    await owner.ask(endpoints.saveConnection, target, {
      name: "Scripted",
      address: modelServer.address,
      key: null,
      ...input,
    }),
  ];
  for (const name of models) {
    results.push(await owner.ask(endpoints.addModel, target, { name }));
  }
  for (const result of results) {
    if (!result.saved) {
      throw new Error("The scripted models failed: " + JSON.stringify(result.failure));
    }
  }
  return connectionId;
}

export async function pickModel(
  owner: Person,
  workspaceId: string,
  model: string,
  {
    key = null,
    contextWindow = 32_000,
  }: { key?: string | null; contextWindow?: number | null } = {},
) {
  const connectionId = await connectModels(owner, workspaceId, { key, models: [model] });
  // As if the endpoint had listed the model with this window.
  await unrestricted((tx) =>
    tx.model.updateMany({
      where: { workspaceId, connectionId, name: model },
      data: { contextWindow },
    }),
  );
  await owner.ask(endpoints.setAskModel, { workspaceId }, { connectionId, model });
}

export async function askNew(asker: Person, workspaceId: string, question: string) {
  const target = { workspaceId, conversationId: randomUUID() };
  await asker.ask(endpoints.ask, target, { question });
  return target;
}

export const setBudget = (
  owner: Person,
  workspaceId: string,
  budget: z.input<typeof endpoints.setBudget.input>["budget"],
) => owner.ask(endpoints.setBudget, { workspaceId }, { budget });

/** Without text, this only continues a paused run. */
export const say = (
  asker: Person,
  target: Target,
  text: string | null,
  id: string = randomUUID(),
) => asker.ask(endpoints.say, target, { id, text });

/** Stops the latest run. */
export const stop = async (asker: Person, target: Target) =>
  asker.ask(endpoints.stopRun, target, { runId: (await read(asker, target)).run.id });

export type Target = Awaited<ReturnType<typeof askNew>>;

export const requestsAbout = (question: string) =>
  modelServer.requests.filter(({ body }) => (JSON.stringify(body) ?? "").includes(question));

export const read = (asker: Person, target: Target) =>
  asker.ask(endpoints.conversation, target, null);

/** The jobs of one conversation in the queue. */
export const jobsOf = ({ conversationId }: Target) =>
  unrestricted(
    (tx) => tx.$queryRaw<Array<{ data: unknown; state: string }>>`
      SELECT data, state::text FROM pgboss.job WHERE singleton_key LIKE ${"%" + conversationId}`,
  );

/** Fails at once when the run ends or pauses in another way. */
export async function untilRun(
  asker: Person,
  target: Target,
  status: RunStatus,
  timeout = 15_000,
): Promise<Conversation> {
  const deadline = Date.now() + timeout;
  for (;;) {
    const conversation = await read(asker, target);
    const { run } = conversation;
    if (run.status === status) {
      return conversation;
    }
    if (!isUnderWay(run.status) || Date.now() > deadline) {
      throw new Error(`The run is ${run.status} (${run.reason}), not ${status}`);
    }
    await sleep(50);
  }
}

/** Who can read a page now, in the form a request names it. */
export async function storedAccess(workspaceId: string, pageId: string): Promise<PageAccessInput> {
  const { pages, readers, pageRoles } = await stored(workspaceId);
  return pages.find(({ id }) => id === pageId)?.access === "selected"
    ? {
        kind: "selected",
        readerIds: readers.filter((row) => row.pageId === pageId).map(({ userId }) => userId),
        roleIds: pageRoles.filter((row) => row.pageId === pageId).map(({ roleId }) => roleId),
      }
    : { kind: "everyone" };
}

/** Runs as the role that owns the tables, past every policy. */
export const unrestricted = <T>(work: (tx: Transaction) => Promise<T>) =>
  db.$transaction(async (tx) => {
    await tx.$executeRaw`SET LOCAL ROLE NONE`;
    return work(tx);
  });

/**
 * Waits until a request needs a row that this transaction has locked. Reads `pg_locks`, because
 * `pg_stat_activity` does not change during a transaction.
 */
export const untilBlocked = (tx: Transaction) =>
  vi.waitFor(
    async () => {
      const blocked =
        await tx.$queryRaw`SELECT count(*)::int AS n FROM pg_locks WHERE NOT granted AND pg_backend_pid() = ANY(pg_blocking_pids(pid))`;
      expect(blocked).not.toEqual([{ n: 0 }]);
    },
    { timeout: 3000 },
  );

export const DAY = 24 * 60 * 60 * 1000;

/** Moves the moment a page went to Trash into the past. The database keeps its own clock. */
export const trashedDaysAgo = (id: string, days: number) =>
  unrestricted((tx) =>
    tx.page.updateMany({
      where: { id },
      data: { trashedAt: new Date(Date.now() - days * DAY) },
    }),
  );

/** Everything stored for a workspace, whoever can read it. */
export function stored(workspaceId: string) {
  return unrestricted(async (tx) => ({
    workspace: await tx.workspace.findUnique({ where: { id: workspaceId } }),
    members: await tx.membership.findMany({ where: { workspaceId }, orderBy: { userId: "asc" } }),
    invitations: await tx.invitation.findMany({ where: { workspaceId }, orderBy: { id: "asc" } }),
    events: await tx.workspaceEvent.findMany({
      where: { workspaceId },
      orderBy: { createdAt: "asc" },
    }),
    pages: await tx.page.findMany({ where: { workspaceId }, orderBy: { id: "asc" } }),
    revisions: await tx.pageRevision.findMany({
      where: { workspaceId },
      orderBy: [{ pageId: "asc" }, { number: "asc" }],
    }),
    readers: await tx.pageReader.findMany({
      where: { workspaceId },
      orderBy: [{ pageId: "asc" }, { userId: "asc" }],
    }),
    pageRoles: await tx.pageReadRole.findMany({
      where: { workspaceId },
      orderBy: [{ pageId: "asc" }, { roleId: "asc" }],
    }),
    roles: await tx.readRole.findMany({
      where: { workspaceId },
      include: { members: { orderBy: { userId: "asc" } } },
      orderBy: { id: "asc" },
    }),
    connections: await tx.modelConnection.findMany({
      where: { workspaceId },
      orderBy: { createdAt: "asc" },
    }),
    models: await tx.model.findMany({
      where: { workspaceId },
      orderBy: [{ connectionId: "asc" }, { name: "asc" }],
    }),
    askModel: await tx.askModel.findUnique({ where: { workspaceId } }),
    budget: await tx.budget.findUnique({ where: { workspaceId } }),
    usage: await tx.modelUsage.findMany({ where: { workspaceId } }),
    conversations: await tx.conversation.findMany({ where: { workspaceId } }),
    runs: await tx.run.findMany({ where: { workspaceId }, orderBy: { createdAt: "asc" } }),
    log: await tx.event.findMany({
      where: { workspaceId },
      orderBy: [{ conversationId: "asc" }, { position: "asc" }],
    }),
  }));
}

/** What a client can tell two responses apart by. */
export async function outcome(request: Promise<Response>) {
  const response = await request;
  return [response.status, await response.text()];
}

export const problem = (status: number, code: ProblemCode) => [
  status,
  JSON.stringify({ error: code }),
];

/** Runs `work` as if this much time had passed. */
export async function later<T>(milliseconds: number, work: () => Promise<T>): Promise<T> {
  vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + milliseconds });
  try {
    return await work();
  } finally {
    vi.useRealTimers();
  }
}
