import { randomInt, randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { connect } from "@company/db";
import type { Transaction } from "@company/db";
import { api, FILE_NAME_HEADER, isUnderWay, noFilter } from "@company/shared";
import type {
  Answering,
  Contract,
  Blocked,
  Conversation,
  CreateIssueInput,
  IssueViewSettings,
  MemberRole,
  PageAccessInput,
  PickedModel,
  ThreadModel,
  ProblemCode,
  RunStatus,
} from "@company/shared";
import { afterAll, expect, vi } from "vite-plus/test";
import type { z } from "zod";
import { createApp } from "../src/app/http.ts";
import type { AppOptions } from "../src/app/http.ts";
import { startWorker } from "../src/app/jobs.ts";
import { runtimeOptions } from "../src/app/options.ts";
import { computerOptions } from "../src/modules/computers/host.service.ts";
import type { Docker } from "../src/platform/docker.ts";
import { readEnv } from "../src/platform/env.ts";
import { hashToken } from "../src/platform/token.ts";
import { answerIn } from "./contracts.ts";
import type { AnswerOf, BodyOf } from "./contracts.ts";
import { startGitHub } from "./github-server.ts";
import { startModelServer } from "./model-server.ts";
import type { HeldAnswer } from "./model-server.ts";
import { runner } from "./runner.ts";

// Vitest replaces BASE_URL with its own value.
export const env = readEnv({
  ...process.env,
  BASE_URL: "http://runhall.test",
  NODE_ENV: "development",
});

const outbox: Array<Parameters<AppOptions["mailer"]["send"]>[0]> = [];

export const modelServer = await startModelServer();
afterAll(modelServer.close);

/**
 * Keeps a scripted answer from ending until `release`: the next one to a request with these words, or
 * what comes after a part of it. A run is so under way for as long as a test needs it, and not for a
 * time that a busy computer can use up. The words must be new, because an earlier test can go on.
 */
export const holdAnswer = (words: string, to: HeldAnswer["to"] = "user") =>
  modelServer.holdAnswer({ words, to });
export const holdAfter = (words: string, until: string) => modelServer.holdAnswer({ words, until });

export const gitHub = await startGitHub();
afterAll(gitHub.close);

export const options = {
  ...runtimeOptions(env),
  mailer: {
    send: (message: (typeof outbox)[number]) => {
      outbox.push(message);
      return Promise.resolve();
    },
  },
  privateModelOrigins: [modelServer.origin],
  gitHubMirror: gitHub.origin,
  testToolOrigins: [modelServer.origin],
  harnesses: ["claude" as const, "codex" as const, "scripted" as const],
  answerDelay: 0,
  runner,
  // Nothing of it is there. Tests of computers bring their own.
  computers: computerOptions({ image: "runhall-none", awake: 1 }),
};

export function startApp(overrides: Partial<AppOptions> = {}) {
  const { app, close } = createApp({ ...options, ...overrides });
  afterAll(close);
  return app;
}

export async function work(overrides: Partial<AppOptions> = {}, docker: Docker | null = null) {
  afterAll(await startWorker({ ...options, ...overrides }, docker));
}

/** Only for reading what the API stored. Tests change state through the API. */
export const db = connect(env.DATABASE_URL);
afterAll(() => db.$disconnect());

const app = startApp();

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

  const cookie = () => [...cookies].map((pair) => pair.join("=")).join("; ");
  const send = (
    method: string,
    path: string,
    body: unknown = null,
    headers: Record<string, string> = {},
  ) =>
    body === null
      ? deliver(method, path, null, headers)
      : deliver(method, path, JSON.stringify(body), {
          "content-type": "application/json",
          ...headers,
        });

  async function deliver(
    method: string,
    path: string,
    body: string | Uint8Array<ArrayBuffer> | null,
    headers: Record<string, string>,
  ) {
    const response = await target.request(
      env.BASE_URL + path,
      {
        method,
        headers: {
          origin: env.BASE_URL,
          cookie: cookie(),
          ...headers,
        },
        body,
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

  const call = <E extends Contract>(endpoint: E, params: Params, input: BodyOf<E>) =>
    send(endpoint.method, fill(endpoint.path, params), input);

  const upload = (
    params: { workspaceId: string; fileId: string },
    name: string,
    content: string | Uint8Array<ArrayBuffer>,
  ) =>
    deliver(api.files.upload.method, fill(api.files.upload.path, params), content, {
      [FILE_NAME_HEADER]: encodeURIComponent(name),
    });

  return {
    send,
    cookie,
    call,
    tryUpload: upload,
    /** Expects success and returns the file, which waits to be sent. */
    upload: async (
      workspaceId: string,
      name: string,
      content: string | Uint8Array<ArrayBuffer>,
    ) => {
      const response = await upload({ workspaceId, fileId: randomUUID() }, name, content);
      expect(response.status).toBe(200);
      return api.files.upload.response.parse(await response.json());
    },
    /** Expects success and returns the parsed answer. */
    ask: async <E extends Answering>(
      endpoint: E,
      params: Params,
      input: BodyOf<E>,
    ): Promise<AnswerOf<E>> => {
      const response = await call(endpoint, params, input);
      if (response.status !== 200) {
        throw new Error(endpoint.path + " " + response.status + " " + (await response.text()));
      }
      return answerIn(endpoint, await response.json());
    },
  };
}

export const viewOf = (more: Partial<IssueViewSettings> = {}): IssueViewSettings => ({
  ...noFilter,
  view: "active",
  group: "status",
  order: "priority",
  layout: "list",
  ...more,
});
export const newView = () => ({
  id: randomUUID(),
  kind: "issue" as const,
  name: "Urgent work",
  settings: viewOf(),
});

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
  const { user } = await visitor.ask(api.accounts.me, {}, null);
  return { ...visitor, ...user };
}
export type Person = Awaited<ReturnType<typeof person>>;

export async function found(owner: Person, name = "Forma") {
  const { id } = await owner.ask(
    api.workspaces.create,
    { workspaceId: randomUUID() },
    { name, timeZone: "UTC" },
  );
  return id;
}

/** Every email to an address, newest first. */
export const mailTo = (email: string) =>
  outbox.filter(({ to }) => to === email.toLowerCase()).toReversed();

/** Waits for an email that contains this path and returns the token that follows it. */
export function tokenFor(email: string, path: string): Promise<string> {
  const link = env.BASE_URL + path;
  return vi.waitFor(
    () => {
      for (const { text } of mailTo(email)) {
        if (text.includes(link)) {
          return text.slice(text.indexOf(link) + link.length).split(/[\s&]/u, 1)[0] ?? "";
        }
      }
      throw new Error("No email to " + email + " with " + path);
    },
    { timeout: 30_000, interval: 5 },
  );
}

export const RESET_PATH = "/reset-password?token=";
export const VERIFY_PATH = "/verify-email?token=";

export const invite = (
  inviter: Person,
  workspaceId: string,
  email: string,
  role: MemberRole = "member",
) => inviter.ask(api.people.invite, { workspaceId }, { email, role });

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
  await newcomer.ask(api.accounts.acceptInvitation, {}, { workspaceId, token });
}

/** Waits until a worker has given every passage its meaning. */
export const untilRead = () =>
  vi.waitFor(
    async () => {
      const rows = await unrestricted(
        (tx) => tx.$queryRaw<Array<object>>`SELECT "id" FROM unread_passages(1)`,
      );
      expect(rows).toEqual([]);
    },
    { timeout: 50_000, interval: 50 },
  );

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
    api.pages.create,
    { workspaceId },
    { title: "Pay", body: "Salaries", parentId: null, access: { kind: "everyone" }, ...input },
  );

export const addIssue = (
  author: Person,
  workspaceId: string,
  input: Partial<CreateIssueInput> = {},
) =>
  author.ask(
    api.issues.create,
    { workspaceId },
    {
      id: randomUUID(),
      title: "Invoice",
      body: "Send it.",
      status: "todo",
      priority: "none",
      assigneeId: null,
      dueOn: null,
      parent: null,
      labelIds: [],
      assignment: null,
      dealId: null,
      companyId: null,
      ...input,
    },
  );

/** Returns the ID of the comment. */
export async function addComment(
  author: Person,
  target: { workspaceId: string; number: number },
  body: string,
  parentId: string | null = null,
) {
  const id = randomUUID();
  const place = { ...target, number: String(target.number) };
  await author.ask(api.issues.comment, place, { id, parentId, body });
  return id;
}

export async function connectModels(
  owner: Person,
  workspaceId: string,
  {
    connectionId = randomUUID(),
    models = ["works"],
    ...input
  }: { connectionId?: string; models?: Array<string> } & Partial<
    z.input<typeof api.models.saveConnection.json>
  > = {},
) {
  const target = { workspaceId, connectionId };
  const results = [
    await owner.ask(api.models.saveConnection, target, {
      name: "Scripted",
      address: modelServer.address,
      key: null,
      ...input,
    }),
  ];
  for (const name of models) {
    results.push(await owner.ask(api.models.add, target, { name }));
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
  const picked = { connectionId, model };
  await owner.ask(api.models.setDefault, { workspaceId }, picked);
  return picked;
}

/**
 * Moves a thread to another model the only way there is. Its model is removed, and the default
 * that comes in its place has to go along with the next message.
 */
export async function replaceModel(
  owner: Person,
  asker: Person,
  target: Target,
  model: string,
  options: Parameters<typeof pickModel>[3] = {},
) {
  const { workspaceId } = target;
  const { model: old } = await read(asker, target);
  const picked = await pickModel(owner, workspaceId, model, options);
  if (old && "connectionId" in old) {
    const { connectionId, model: name } = old;
    await owner.ask(api.models.remove, { workspaceId, connectionId }, { name });
  }
  return picked;
}

/** The model of the workspace that a thread runs on. */
export async function providerModel(asker: Person, target: Target): Promise<PickedModel> {
  const { model } = await read(asker, target);
  if (!model || "deviceId" in model) {
    throw new Error("This thread has no model of the workspace");
  }
  return model;
}

const helpers = new Map<string, Promise<string>>();

/** A private agent of this person without a model, for tests that need no particular one. */
export function helperOf(maker: Person, workspaceId: string) {
  const key = maker.id + workspaceId;
  const agentId = randomUUID();
  const helper =
    helpers.get(key) ??
    maker
      .ask(
        api.agents.create,
        { workspaceId, agentId },
        {
          name: "Helper",
          face: "🤖",
          instructions: "Answer from our pages.",
          model: null,
          skillIds: [],
          access: { kind: "private" },
        },
      )
      .then(() => agentId);
  helpers.set(key, helper);
  return helper;
}

/** A question to the helper of this person, on the default model that the workspace has now. */
export async function askingHelper(asker: Person, workspaceId: string, question: string) {
  const agentId = await helperOf(asker, workspaceId);
  const { default: model } = await asker.ask(api.models.listChoices, { workspaceId }, null);
  return { agentId, shared: false, question, files: [], skills: [], ...(model && { model }) };
}

/** Asks this agent, or else the helper of this person. */
export async function askNew(
  asker: Person,
  workspaceId: string,
  question: string,
  agentId?: string,
  skills: Array<string> = [],
  files: Array<string> = [],
) {
  const target = { workspaceId, conversationId: randomUUID() };
  const input = agentId
    ? { agentId, shared: false, question }
    : await askingHelper(asker, workspaceId, question);
  await asker.ask(api.conversations.ask, target, { ...input, files, skills });
  return target;
}

/** For every provider in the workspace, which is one in most tests. */
export async function setBudget(
  owner: Person,
  workspaceId: string,
  budget: z.input<typeof api.models.setBudget.json>["budget"],
) {
  const { connections } = await owner.ask(api.models.readSettings, { workspaceId }, null);
  for (const { id: connectionId } of connections) {
    await owner.ask(api.models.setBudget, { workspaceId, connectionId }, { budget });
  }
}

/** Whoever sets it is the owner or an admin. */
export const setPersonBudget = (
  setter: Person,
  workspaceId: string,
  { id: userId }: Person,
  budget: z.input<typeof api.spending.setPersonBudget.json>["budget"],
) => setter.ask(api.spending.setPersonBudget, { workspaceId, userId }, { budget });

/** Why work pauses when a person has used their budget. */
export const usedUpBy = ({ name }: Person) => ({
  kind: "weekly_budget_used_up" as const,
  person: name,
});

/** Why work pauses when a provider has used its budget. */
export const usedUp = (provider = "Scripted") => ({ kind: "budget_used_up" as const, provider });

/** Without text, this only continues a paused run. */
export const say = (
  asker: Person,
  target: Target,
  text: string | null,
  id: string = randomUUID(),
  model?: ThreadModel,
) =>
  asker.ask(api.conversations.say, target, {
    files: [],
    skills: [],
    id,
    text,
    ...(model && { model }),
  });

/** Stops the latest run. */
export const stop = async (asker: Person, target: Target) =>
  asker.ask(api.runs.stop, target, { runId: (await read(asker, target)).run.id });

export type Target = { workspaceId: string; conversationId: string };

/**
 * Tells the requests about one workspace from all others. Two groups of four letters, because the
 * scripted researcher looks for the longest word, and takes a whole UUID for the ID of a page.
 */
export const markOf = (workspaceId: string) => workspaceId.slice(4, 13);

export const requestsAbout = (question: string) =>
  modelServer.requests.filter(({ body }) => (JSON.stringify(body) ?? "").includes(question));

export const read = (asker: Person, target: Target) =>
  asker.ask(api.conversations.read, target, null);

/** The jobs of one conversation in the queue. */
export const jobsOf = ({ conversationId }: Target) =>
  unrestricted(
    (tx) => tx.$queryRaw<Array<{ data: unknown; state: string }>>`
      SELECT data, state::text FROM pgboss.job WHERE singleton_key LIKE ${"%" + conversationId}`,
  );

/** Waits until nothing that a task told this thread is on its way. */
export const untilDelivered = ({ conversationId }: Target) =>
  vi.waitFor(
    async () => {
      const jobs = await unrestricted(
        (tx) => tx.$queryRaw<Array<{ state: string }>>`
          SELECT state::text FROM pgboss.job WHERE name = 'threads' AND data->>'kind' = 'deliver'
            AND data->>'conversationId' = ${conversationId}`,
      );
      expect(jobs.length).toBeGreaterThan(0);
      expect(jobs.filter(({ state }) => state !== "completed")).toEqual([]);
    },
    { timeout: 40_000, interval: 100 },
  );

/** Fails at once when the run ends or pauses in another way. */
export async function untilRun(
  asker: Person,
  target: Target,
  status: RunStatus,
  timeout = 90_000,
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

/** Who can read a page now, in the form a request names it. Its owner can open every page. */
export async function accessOf(
  owner: Person,
  workspaceId: string,
  pageId: string,
): Promise<PageAccessInput> {
  const { access } = await owner.ask(api.pages.read, { workspaceId, pageId }, null);
  return access.kind === "selected"
    ? {
        kind: "selected",
        readerIds: access.readers.map(({ userId }) => userId),
        roleIds: access.roles.map(({ id }) => id),
      }
    : access;
}

/** Runs as the role that owns the tables, past every policy. */
export const unrestricted = <T>(
  work: (tx: Transaction) => Promise<T>,
  limit: { timeout?: number } = {},
) =>
  db.$transaction(async (tx) => {
    await tx.$executeRaw`SET LOCAL ROLE NONE`;
    return work(tx);
  }, limit);

/**
 * Waits until this many requests need a row that this transaction has locked, or one that such a
 * request holds. Reads `pg_locks`, because `pg_stat_activity` does not change during a transaction.
 */
export const untilBlocked = (tx: Transaction, requests = 1) =>
  vi.waitFor(
    async () => {
      const [blocked] = await tx.$queryRaw<[{ n: number }]>`
        WITH waiting AS (SELECT DISTINCT pid, pg_blocking_pids(pid) AS behind FROM pg_locks WHERE NOT granted),
          direct AS (SELECT pid FROM waiting WHERE pg_backend_pid() = ANY(behind))
        SELECT count(*)::int AS n FROM waiting
        WHERE pid IN (SELECT pid FROM direct) OR behind && ARRAY(SELECT pid FROM direct)`;
      expect(blocked.n).toBeGreaterThanOrEqual(requests);
    },
    { timeout: 3000 },
  );

/** Waits until a statement like this waits for a lock that this transaction has. */
export const untilWants = (tx: Transaction, statement: RegExp) =>
  vi.waitFor(async () => {
    await tx.$executeRaw`SELECT pg_stat_clear_snapshot()`;
    const waiting = await tx.$queryRaw<Array<{ query: string }>>`
      WITH RECURSIVE behind AS (
        SELECT pg_backend_pid() AS pid
        UNION
        SELECT l.pid FROM pg_locks l JOIN behind ON behind.pid = ANY(pg_blocking_pids(l.pid))
        WHERE NOT l.granted
      )
      SELECT a."query" FROM pg_stat_activity a JOIN behind USING (pid)
      WHERE a.pid <> pg_backend_pid()`;
    expect(waiting.map(({ query }) => query).join("\n")).toMatch(statement);
  }, 10_000);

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
    issues: await tx.issue.findMany({ where: { workspaceId }, orderBy: { number: "asc" } }),
    issueRevisions: await tx.issueRevision.findMany({
      where: { workspaceId },
      orderBy: [{ issueId: "asc" }, { number: "asc" }],
    }),
    workEvents: await tx.workEvent.findMany({
      where: { workspaceId },
      orderBy: { createdAt: "asc" },
    }),
    routines: await tx.routine.findMany({
      where: { workspaceId },
      include: { runs: { orderBy: { id: "asc" } } },
      orderBy: { id: "asc" },
    }),
    projects: await tx.project.findMany({
      where: { workspaceId },
      include: { served: { orderBy: { projectId: "asc" } } },
      orderBy: { id: "asc" },
    }),
    companies: await tx.company.findMany({
      where: { workspaceId },
      include: { labels: { orderBy: { labelId: "asc" } }, links: { orderBy: { id: "asc" } } },
      orderBy: { id: "asc" },
    }),
    contacts: await tx.contact.findMany({
      where: { workspaceId },
      include: { emails: { orderBy: { address: "asc" } } },
      orderBy: { id: "asc" },
    }),
    stages: await tx.dealStage.findMany({ where: { workspaceId }, orderBy: { position: "asc" } }),
    fields: await tx.salesField.findMany({
      where: { workspaceId },
      include: { choices: { orderBy: { id: "asc" } }, values: { orderBy: { id: "asc" } } },
      orderBy: { id: "asc" },
    }),
    deals: await tx.deal.findMany({
      where: { workspaceId },
      include: {
        contacts: { orderBy: { contactId: "asc" } },
        labels: { orderBy: { labelId: "asc" } },
        links: { orderBy: { id: "asc" } },
      },
      orderBy: { id: "asc" },
    }),
    updates: await tx.workUpdate.findMany({
      where: { workspaceId },
      orderBy: { createdAt: "asc" },
    }),
    labels: await tx.label.findMany({
      where: { workspaceId },
      include: { issues: true },
      orderBy: { id: "asc" },
    }),
    views: await tx.savedView.findMany({ where: { workspaceId }, orderBy: { id: "asc" } }),
    comments: await tx.issueComment.findMany({
      where: { workspaceId },
      orderBy: [{ issueId: "asc" }, { position: "asc" }],
    }),
    followers: await tx.issueFollower.findMany({
      where: { workspaceId },
      orderBy: [{ issueId: "asc" }, { userId: "asc" }],
    }),
    relations: await tx.issueRelation.findMany({
      where: { workspaceId },
      orderBy: [{ source: "asc" }, { kind: "asc" }, { target: "asc" }],
    }),
    issueCounter: await tx.issueCounter.findUnique({ where: { workspaceId } }),
    skills: await tx.skill.findMany({
      where: { workspaceId },
      include: { versions: { orderBy: { number: "asc" }, include: { files: true } } },
      orderBy: { id: "asc" },
    }),
    plugins: await tx.plugin.findMany({ where: { workspaceId }, orderBy: { id: "asc" } }),
    servers: await tx.mcpServer.findMany({ where: { workspaceId }, orderBy: { id: "asc" } }),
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
    actors: await tx.actor.findMany({ where: { workspaceId }, orderBy: { id: "asc" } }),
    agents: await tx.agent.findMany({
      where: { workspaceId },
      include: {
        versions: { orderBy: { number: "asc" } },
        shares: { orderBy: { userId: "asc" } },
      },
      orderBy: { id: "asc" },
    }),
    notes: await tx.personNote.findMany({ where: { workspaceId }, orderBy: { revision: "asc" } }),
    defaultModel: await tx.defaultModel.findUnique({ where: { workspaceId } }),
    personBudgets: await tx.personBudget.findMany({
      where: { workspaceId },
      orderBy: { personId: "asc" },
    }),
    usage: await tx.modelUsage.findMany({
      where: { workspaceId },
      omit: { id: true },
      orderBy: [{ day: "asc" }, { model: "asc" }],
    }),
    conversations: await tx.conversation.findMany({ where: { workspaceId } }),
    requests: await tx.request.findMany({ where: { workspaceId }, orderBy: { createdAt: "asc" } }),
    toolRules: await tx.agentToolRule.findMany({ where: { workspaceId } }),
    toolGrants: await tx.toolGrant.findMany({ where: { workspaceId } }),
    tasks: await tx.task.findMany({ where: { workspaceId }, orderBy: { createdAt: "asc" } }),
    owners: await tx.threadOwner.findMany({
      where: { workspaceId },
      orderBy: [{ conversationId: "asc" }, { userId: "asc" }],
    }),
    runs: await tx.run.findMany({ where: { workspaceId }, orderBy: { createdAt: "asc" } }),
    computers: await tx.computer.findMany({ where: { workspaceId }, orderBy: { id: "asc" } }),
    devices: await tx.device.findMany({ where: { workspaceId }, orderBy: { id: "asc" } }),
    files: await tx.file.findMany({
      where: { workspaceId },
      omit: { content: true },
      orderBy: { id: "asc" },
    }),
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

export const problem = (
  status: number,
  code: ProblemCode,
  named: {
    provider?: string;
    people?: Array<string>;
    blocked?: Blocked;
    triesLeft?: number;
  } = {},
) => [status, JSON.stringify({ error: code, ...named })];
/** What a request for a model of this provider answers when its budget is used up. */
export const refusedBy = (provider = "Scripted") => problem(409, "budget_used_up", { provider });

/** What a request that counts for this person answers when their budget is used up. */
export const refusedFor = ({ name }: Person) =>
  problem(409, "weekly_budget_used_up", { people: [name] });

/** Runs `work` as if this much time had passed. */
export async function later<T>(milliseconds: number, work: () => Promise<T>): Promise<T> {
  vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + milliseconds });
  try {
    return await work();
  } finally {
    vi.useRealTimers();
  }
}

/**
 * Let both child transactions finish before a worker can take either delivery. The trigger is on the
 * table that has the rows. On `pgboss.job` above it, it locks both, and so do workers, in another order.
 */
export const holdDeliveries = () =>
  unrestricted(async (tx) => {
    await tx.$executeRaw`CREATE FUNCTION later() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN NEW.start_after := now() + interval '1 hour'; RETURN NEW; END $$`;
    await tx.$executeRaw`CREATE TRIGGER later BEFORE INSERT ON pgboss.job_common FOR EACH ROW WHEN (NEW.name='threads') EXECUTE FUNCTION later()`;
  });
export const releaseDeliveries = () =>
  unrestricted(async (tx) => {
    await tx.$executeRaw`DROP FUNCTION later() CASCADE`;
    return tx.$executeRaw`UPDATE pgboss.job SET start_after=now() WHERE name='threads' AND start_after>now()`;
  });

/** A computer that waits for someone to allow it. */
export async function askingComputer() {
  const { id: requestId, code } = await browser().ask(
    api.devices.request,
    {},
    {
      name: "MacBook",
      platform: "macos",
      keyHash: hashToken(randomUUID()),
      folder: "~/.runhall/devices",
    },
  );
  return { requestId, code };
}
