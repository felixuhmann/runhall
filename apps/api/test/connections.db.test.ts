import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { api } from "@company/shared";
import type { ToolOwner, AccountAction } from "@company/shared";
import {
  describe,
  afterAll,
  beforeAll,
  beforeEach,
  expect,
  it,
  vi,
  onTestFinished,
} from "vite-plus/test";
import { z } from "zod";
import { aliasOf } from "../src/modules/connections/connected-tools.rules.ts";
import {
  holdAnswer,
  pickModel,
  untilRun,
  work as serve,
  requestsAbout,
  stop,
  read,
  browser,
  env,
  found,
  join,
  modelServer,
  options,
  person,
  unrestricted,
} from "./harness.ts";
import type { Person } from "./harness.ts";
import { changing, doing, lessonsIn, loading, undo } from "./learning-harness.ts";
import { addSkill, upload } from "./skill-harness.ts";
import { openToolCaller } from "./tool-calls.ts";
import { noticeLostWorkersAfter, startWorkerProcess } from "./worker-process.ts";

const toModel = z.object({
  messages: z.array(z.object({ role: z.string(), content: z.unknown() })),
});
const caller = openToolCaller(options);
type AgentWork = Parameters<typeof caller.prepare>[0];
afterAll(caller.close);
const fixture = modelServer.mail;
const address = modelServer.origin + "/mail";
const serverId = randomUUID();
const privateId = randomUUID();
const agentId = randomUUID();
const me = { kind: "me" } as const;
const agent = { kind: "agent", agentId } as const;
const workspace = { kind: "workspace" } as const;
let owner: Person;
let alex: Person;
let workspaceId: string;
const target = () => ({ workspaceId, serverId });
async function server(visitor = owner) {
  const [saved] = await visitor.ask(api.toolServers.list, { workspaceId }, null);
  if (!saved) {
    throw new Error("Missing server");
  }
  return saved;
}
async function binding(scope: ToolOwner, visitor = owner) {
  const saved = await server(visitor);
  return {
    owner: scope,
    returnTo: `/w/${workspaceId}/connections/mcp-servers`,
    revision: saved.accounts.find((item) => item.owner.kind === scope.kind)?.revision ?? null,
  };
}
async function connect(scope: ToolOwner, key: string, visitor = owner) {
  return visitor.ask(api.toolServers.connect, target(), {
    ...(await binding(scope, visitor)),
    label: scope.kind + " mailbox",
    requestId: randomUUID(),
    method: { kind: "key", key },
  });
}
async function change(action: AccountAction["action"]) {
  const grant = await binding(agent);
  if (!grant.revision) {
    throw new Error("Missing account");
  }
  return owner.ask(api.toolServers.changeAccount, target(), {
    ...grant,
    revision: grant.revision,
    action,
  });
}
async function choose(id: string, names: Array<string>, base = 1) {
  const [saved] = await owner.ask(api.toolServers.listOfAgent, { workspaceId, agentId: id }, null);
  const source = saved?.accounts[0];
  if (!source) {
    throw new Error("Missing account");
  }
  const tools = source.tools
    .filter((tool) => names.includes(tool.name))
    .map((tool) => ({ ...tool, serverId }));
  return owner.ask(api.toolServers.setToolsOfAgent, { workspaceId, agentId: id }, { base, tools });
}
const work = (id = agentId, user = owner.id, privateTo: string | null = null): AgentWork => ({
  ...target(),
  agentId: id,
  version: 2,
  reader: id === agentId ? { agentId, privateTo } : { userId: user },
});
const prepare = (run: AgentWork, name = "send") => caller.prepare(run, name);
async function proposal(run: AgentWork) {
  const ready = await prepare(run);
  if (ready.kind !== "ready") {
    throw new Error("Tool unavailable");
  }
  return ready;
}
const hello = { subject: "Hello" };
const commit = async () => true;
const signal = () => new AbortController().signal;
async function call(run = work(), name = "send") {
  const request = await prepare(run, name);
  if (request.kind === "blocked") {
    return request;
  }
  return caller.call(run, request, hello, signal(), commit);
}

beforeAll(async () => {
  owner = await person("Mira");
  alex = await person("Alex");
});

beforeEach(async () => {
  fixture.reset();
  workspaceId = await found(owner);
  await join(owner, workspaceId, alex);
  for (const id of [privateId, agentId]) {
    await owner.ask(
      api.agents.create,
      { workspaceId, agentId: id },
      {
        name: "Mail",
        skillIds: [],
        instructions: "Prepare mail",
        face: "📬",
        model: null,
        access: id === agentId ? { kind: "public", reads: [], edits: [] } : { kind: "private" },
      },
    );
  }
  await owner.ask(api.agents.share, { workspaceId, agentId: privateId }, { userIds: [alex.id] });
  await owner.ask(api.toolServers.add, target(), {
    name: "Mail",
    address,
    agentId: null,
    headers: {},
  });
  await connect(workspace, "team-key");
  await choose(agentId, ["read", "send"]);
});

it("starts a newly discovered tool on Ask and a read-only tool on On", async () => {
  fixture.count = 3;
  await connect(me, "private-key");
  await choose(privateId, ["read", "mail_2"]);
  const settings = await owner.ask(api.agentTools.list, { workspaceId, agentId: privateId }, null);
  expect(settings.find((item) => item.title === "Mail · mail_2")).toMatchObject({
    rule: "ask",
    set: null,
  });
  expect(settings.find((item) => item.title === "Mail · read")).toMatchObject({
    rule: "on",
    set: null,
  });
});

it("counts the letters of an address as it is saved", async () => {
  const add = (path: string) =>
    owner.call(
      api.toolServers.add,
      { workspaceId, serverId: randomUUID() },
      { name: "Long", address: address + path, agentId: null, headers: {} },
    );
  const room = 2048 - address.length - 1;
  const fits = "/" + "ä".repeat(Math.floor(room / 6)) + "a".repeat(room % 6);
  expect((await add(fits + "a")).status).toBe(400);
  expect((await add(fits)).status).toBe(200);
  const all = await owner.ask(api.toolServers.list, { workspaceId }, null);
  expect(all.map((it) => it.address.length)).toContain(2048);
});

it("checks management before validating a private address", async () => {
  const params = { workspaceId, serverId: randomUUID() };
  const input = {
    name: "Other",
    address: "https://127.0.0.1/mail",
    agentId: null,
    headers: {},
  };
  expect((await alex.call(api.toolServers.add, params, input)).status).toBe(403);
  expect((await owner.call(api.toolServers.add, params, input)).status).toBe(502);
  await expect(connect(agent, "agent-key", alex)).rejects.toThrow("forbidden");
});

it("discovers per account, versions tools, and sends as the acting reader in both thread modes", async () => {
  fixture.count = 200;
  await connect(me, "private-key");
  await connect(me, "reader-key", alex);
  await connect(workspace, "team-key");
  const mine = await server();
  expect(mine.accounts[0]?.tools).toHaveLength(200);
  expect(JSON.stringify(mine)).not.toContain("private-key");
  const other = await server(alex);
  expect(other.accounts).toHaveLength(1);
  expect(other.accounts[0]?.tools).toHaveLength(1);
  await choose(privateId, ["read", "send", "mail_199"]);
  await alex.ask(api.agents.update, { workspaceId, agentId: privateId }, { version: 2 });
  expect(await call(work(privateId), "mail_199")).toMatchObject({ kind: "success" });
  expect(await call(work(privateId, alex.id))).toMatchObject({ kind: "blocked" });
  expect(await call(work(privateId, alex.id), "read")).toMatchObject({ kind: "success" });
  expect(await call()).toMatchObject({ kind: "success" });
  fixture.count = 2;
  await connect(agent, "agent-key");
  expect(await call(work(agentId, alex.id, alex.id))).toMatchObject({ kind: "success" });
  expect(fixture.calls.map((item) => item.account)).toEqual([
    "private-key",
    "reader-key",
    "team-key",
    "agent-key",
  ]);
  expect(fixture.headers).toBe(true);
});

it("refuses stale grants, changed definitions and revoked overrides until explicit inheritance", async () => {
  const run = work();
  await connect(agent, "original-key");
  const old = await proposal(run);
  await connect(agent, "new-key");
  expect(await caller.call(run, old, hello, signal(), commit)).toMatchObject({ kind: "blocked" });
  fixture.count = 1;
  expect(await call(run)).toMatchObject({ kind: "blocked" });
  fixture.count = 2;
  await change({ kind: "revoke" });
  expect(await call(run)).toMatchObject({
    kind: "blocked",
    text: expect.stringContaining("agent mailbox"),
  });
  expect(fixture.calls).toHaveLength(0);
  await change({ kind: "inherit", workspaceRevision: (await binding(workspace)).revision });
  expect(await call(run)).toMatchObject({ kind: "success" });
  expect(fixture.calls.at(-1)?.account).toBe("team-key");
});

async function discover(
  scope: ToolOwner = agent,
  clientId: string | null = null,
  returnTo = `/w/${workspaceId}/agents/${agentId}/settings/tools`,
) {
  return owner.ask(api.toolServers.connect, target(), {
    ...(await binding(scope)),
    requestId: randomUUID(),
    label: "OAuth",
    returnTo,
    method: { kind: "discover", clientId },
  });
}
async function start(returnTo?: string) {
  const answer = await discover(agent, null, returnTo);
  if (answer.kind !== "authorize") {
    throw new Error("No redirect");
  }
  const url = new URL(answer.url);
  expect(url.searchParams.get("code_challenge_method")).toBe("S256");
  const auth = await fetch(url, { redirect: "manual" });
  const callback = new URL(auth.headers.get("location") ?? "");
  return callback.pathname + callback.search;
}

function spender() {
  const child = spawn(
    process.execPath,
    [
      "--import",
      "tsx",
      "test/refresh-process.ts",
      workspaceId,
      agentId,
      serverId,
      modelServer.origin,
    ],
    {
      cwd: resolve(import.meta.dirname, ".."),
      env: {
        ...process.env,
        DATABASE_URL: env.DATABASE_URL,
        BASE_URL: env.BASE_URL,
        NODE_ENV: "development",
      },
      stdio: "ignore",
    },
  );
  const exit = new Promise<number | null>((finish) => {
    child.once("exit", finish);
  });
  onTestFinished(() => {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill("SIGKILL");
    }
  });
  return { child, exit };
}

it("binds single-use PKCE to the initiating session, then rotates an expired token once", async () => {
  const denied = await start();
  expect(
    (await owner.send("GET", denied + "&error=access_denied")).headers.get("location"),
  ).toContain("failed");
  const callback = await start();
  expect((await alex.send("GET", callback)).headers.get("location")).toContain("failed");
  expect((await owner.send("GET", callback)).headers.get("location")).toContain("connected");
  expect((await owner.send("GET", callback)).headers.get("location")).toContain("failed");
  expect(fixture.exchanges).toBe(1);
  expect(fixture.registrations).toBe(2);
  const results = await Promise.all([spender().exit, spender().exit]);
  expect(results).toEqual([0, 0]);
  expect(fixture.refreshes).toBe(1);
  expect(fixture.calls.slice(-2).map((item) => item.account)).toEqual(["new-token", "new-token"]);
  const rows = await unrestricted((tx) => tx.connection.findMany({ where: { workspaceId } }));
  expect(JSON.stringify(rows)).not.toMatch(/rotated|new-token|private-key/u);
});

it("requires reconnect after a lost refresh reply and never sends as the default", async () => {
  await signedIn(0);
  fixture.refresh = "lost";
  expect(await call()).toMatchObject({ kind: "blocked" });
  expect(await call()).toMatchObject({
    kind: "blocked",
    text: expect.stringContaining("OAuth"),
  });
  expect(fixture.calls).toEqual([]);
  expect(fixture.refreshes).toBe(1);
});

it("will not spend a rotating token again after the worker dies", async () => {
  await signedIn(0);
  fixture.refresh = "hang";
  const worker = spender();
  await vi.waitFor(() => expect(fixture.refreshes).toBe(1), { timeout: 15_000 });
  worker.child.kill("SIGKILL");
  await worker.exit;
  await unrestricted((tx) =>
    tx.connection.updateMany({ where: { workspaceId, agentId }, data: { startedAt: new Date(0) } }),
  );
  expect(await call()).toMatchObject({ kind: "blocked" });
  expect(fixture.refreshes).toBe(1);
  expect((await server()).accounts.find((item) => item.owner.kind === "agent")?.status).toBe(
    "reconnect",
  );
});

it("keeps the previous grant on failed sign-in, and blocks changed grants, redirects and extra scopes", async () => {
  await connect(agent, "working-key");
  const callback = await start();
  await connect(agent, "replacement-key");
  expect((await owner.send("GET", callback)).headers.get("location")).toContain("failed");
  expect(fixture.exchanges).toBe(0);
  await expect(connect(agent, "invalid")).rejects.toThrow("sign_in_failed");
  fixture.issuer = "https://127.0.0.1/";
  await expect(start()).rejects.toThrow("sign_in_failed");
  fixture.issuer = "";
  fixture.answer = "deny";
  expect(await call()).toMatchObject({ kind: "failed" });
  expect(fixture.calls).toEqual([{ name: "send", account: "replacement-key" }]);
  const row = (await server()).accounts.find((item) => item.owner.kind === "agent");
  expect(row).toMatchObject({ status: "reconnect" });
  const registrations = fixture.registrations;
  const retry = await discover(agent, "runhall");
  expect(retry.kind === "authorize" && new URL(retry.url).searchParams.get("scope")).toBe(
    "mail.read mail.send",
  );
  expect(fixture.registrations).toBe(registrations);
  const redirect = { workspaceId, serverId: randomUUID() };
  await owner.ask(api.toolServers.add, redirect, {
    name: "Redirect",
    agentId: null,
    headers: {},
    address: modelServer.origin + "/redirect",
  });
  await expect(
    owner.ask(api.toolServers.connect, redirect, {
      returnTo: `/w/${workspaceId}/connections/mcp-servers`,
      owner: me,
      revision: null,
      label: "Me",
      requestId: randomUUID(),
      method: { kind: "discover", clientId: null },
    }),
  ).rejects.toThrow("server_unavailable");
  fixture.issuer = modelServer.origin + "/redirect";
  await expect(start()).rejects.toThrow("sign_in_failed");
  expect(fixture.blocked).toBe(0);
});

it("does not repeat a dispatch, limits replies, propagates progress and stops", async () => {
  await connect(agent, "new-token");
  const run = work();
  for (const answer of ["drop", "redirect", "huge"]) {
    fixture.answer = answer;
    expect(await call(run)).toMatchObject({ kind: "unknown" });
  }
  expect(fixture.blocked).toBe(0);
  fixture.answer = "large";
  expect(await call(run)).toMatchObject({ kind: "success", truncated: true });
  fixture.answer = "error";
  expect(await call(run)).toEqual({ kind: "failed", text: "Refused [redacted]" });
  fixture.answer = "progress";
  const progress: Array<number> = [];
  const brief = openToolCaller({ ...options, limits: { toolSilence: 2000 } });
  onTestFinished(brief.close);
  const ready = await proposal(run);
  const controller = new AbortController();
  const send = (target: typeof caller, stop = signal()) =>
    target.call(run, ready, hello, stop, commit, (n) => progress.push(n));
  expect(await send(brief)).toMatchObject({ kind: "success" });
  expect(progress).toContain(30);
  fixture.answer = "silent";
  const received = (count: number) =>
    vi.waitFor(() => expect(fixture.calls).toHaveLength(count), { timeout: 10_000 });
  const silent = send(brief);
  await received(7);
  expect(await silent).toMatchObject({ kind: "unknown" });
  const stopped = send(caller, controller.signal);
  await received(8);
  controller.abort();
  expect(await stopped).toMatchObject({ kind: "unknown" });
  // A server that keeps reporting progress is still subject to the total limit.
  fixture.answer = "busy";
  progress.length = 0;
  const bounded = openToolCaller({ ...options, limits: { toolTotal: 2000 } });
  onTestFinished(bounded.close);
  const busy = send(bounded);
  await received(9);
  expect(await busy).toMatchObject({ kind: "unknown" });
  expect(progress).toContain(1);
  expect(fixture.calls).toHaveLength(9);
});

it("uses the legacy session, refuses incomplete lists, and deletes grants with their owners", async () => {
  fixture.discovery = "legacy";
  await connect(agent, "legacy-key");
  expect(await call()).toMatchObject({ kind: "success" });
  expect(fixture.headers).toBe(true);
  fixture.loop = true;
  await expect(connect(agent, "loop-key")).rejects.toThrow("server_unavailable");
  fixture.loop = false;
  await connect(me, "reader-key", alex);
  expect(
    await unrestricted((tx) => tx.connection.count({ where: { workspaceId, userId: alex.id } })),
  ).toBe(1);
  await owner.ask(api.people.remove, { workspaceId, userId: alex.id }, null);
  expect(
    await unrestricted((tx) => tx.connection.count({ where: { workspaceId, userId: alex.id } })),
  ).toBe(0);
  await owner.ask(api.toolServers.remove, target(), null);
  expect(await unrestricted((tx) => tx.connection.count({ where: { workspaceId } }))).toBe(0);
});

it("binds a credential to its row even for the same address", async () => {
  await connect(agent, "other-account");
  await unrestricted(async (tx) => {
    const row = await tx.connection.findFirstOrThrow({ where: { workspaceId, agentId } });
    await tx.connection.updateMany({
      where: { workspaceId, agentId: null },
      data: { sealed: row.sealed },
    });
  });
  const saved = await server();
  expect(saved.accounts.find((item) => item.owner.kind === "workspace")?.status).toBe("reconnect");
  expect(saved.accounts.find((item) => item.owner.kind === "agent")?.status).toBe("ready");
});

it("keeps selected tools through edits and restores them as part of a version", async () => {
  const params = { workspaceId, agentId };
  const current = await owner.ask(api.agents.read, params, null);
  const next = await owner.ask(api.agents.save, params, {
    base: { name: current.name, face: current.face, version: 2 },
    name: current.name,
    face: current.face,
    model: null,
    instructions: "New job",
    skillIds: [],
  });
  expect(next.newest.tools).toEqual(current.newest.tools);
  const removed = await owner.ask(api.toolServers.setToolsOfAgent, params, { base: 3, tools: [] });
  expect(removed.newest.number).toBe(4);
  expect(
    (await owner.ask(api.toolServers.setToolsOfAgent, params, { base: 3, tools: [] })).newest
      .number,
  ).toBe(4);
  await expect(
    owner.ask(api.toolServers.setToolsOfAgent, params, { base: 3, tools: current.newest.tools }),
  ).rejects.toThrow("changed_elsewhere");
  const restored = await owner.ask(api.agents.restore, { ...params, number: "2" }, { base: 4 });
  expect(restored.newest.tools).toEqual(current.newest.tools);
  expect(restored.newest.instructions).toBe(current.newest.instructions);
});

it("requires valid arguments and a committed send decision", async () => {
  const run = work();
  const ready = await proposal(run);
  let claims = 0;
  const stop = new AbortController();
  const decide = async () => {
    claims++;
    return false;
  };
  expect(await caller.call(run, ready, {}, stop.signal, decide)).toMatchObject({
    kind: "blocked",
    why: "invalid_input",
    text: expect.stringContaining("subject"),
  });
  expect(claims).toBe(0);
  expect(await caller.call(run, ready, hello, stop.signal, decide)).toMatchObject({
    kind: "blocked",
  });
  expect(claims).toBe(1);
  expect(fixture.calls).toEqual([]);
});

it("recognizes a repeated sign-in, refreshes the catalog and blocks a removed server", async () => {
  fixture.guest = true;
  const input = {
    ...(await binding(agent)),
    requestId: randomUUID(),
    label: "Public",
    method: { kind: "discover", clientId: null } as const,
  };
  await owner.ask(api.toolServers.connect, target(), input);
  const lists = fixture.lists;
  await owner.ask(api.toolServers.connect, target(), input);
  expect(fixture.lists).toBe(lists);
  const run = work();
  expect(await call(run)).toMatchObject({ kind: "success" });
  expect(fixture.calls).toEqual([{ name: "send", account: "guest" }]);
  fixture.count = 1;
  await change({ kind: "refresh" });
  expect(await prepare(run)).toMatchObject({ kind: "blocked" });
  await owner.ask(api.toolServers.remove, target(), null);
  await expect(prepare(run)).rejects.toThrow("changed_elsewhere");
  expect(fixture.calls).toHaveLength(1);
});

it("never displays a bearer key echoed in a denial or tool description", async () => {
  await connect(agent, "account-token");
  fixture.answer = "echo";
  const result = await call();
  expect(result.kind).toBe("failed");
  expect(JSON.stringify([result, await server()])).not.toContain("account-token");
  fixture.description = "For another-key";
  await expect(connect(agent, "another-key")).rejects.toThrow("server_unavailable");
  expect(JSON.stringify(await server())).not.toContain("another-key");
});

it.each([
  ["rpc", "failed", "subject too long [redacted]"],
  ["slow", "failed", "Rejected [redacted]"],
  ["unauthorized", "failed", "Rejected [redacted]"],
  ["down", "unknown", "Runhall does not send it again"],
])("reports the actual %s answer exactly once", async (answer, kind, message) => {
  fixture.answer = answer;
  expect(await call()).toMatchObject({ kind, text: expect.stringContaining(message) });
  expect(fixture.calls).toHaveLength(1);
});

it("keeps the default usable when one operation is forbidden", async () => {
  fixture.answer = "forbidden";
  expect(await call()).toEqual({ kind: "failed", text: "Rejected [redacted]" });
  fixture.answer = "ok";
  expect(await call(work(), "read")).toMatchObject({ kind: "success" });
});

it("requires reconnect without saving an oversized scope", async () => {
  fixture.answer = "overscope";
  expect(await call()).toMatchObject({ kind: "failed" });
  expect((await server()).accounts[0]?.status).toBe("reconnect");
});

it("ignores an unrelated stream refusal when a call reply is lost", async () => {
  Object.assign(fixture, { side: true, discovery: "legacy", answer: "drop" });
  expect(await call()).toMatchObject({ kind: "unknown" });
  expect(fixture.calls).toHaveLength(1);
  expect((await server()).accounts[0]?.status).toBe("ready");
});

async function signedIn(expires: number) {
  fixture.expires = expires;
  expect((await owner.send("GET", await start())).headers.get("location")).toContain("connected");
}
it.each([45, 3600])("renews once before sending with %i seconds left", async (seconds) => {
  await signedIn(seconds);
  fixture.reject = seconds === 45 ? "" : "expired-token";
  expect(await call()).toMatchObject({ kind: "success" });
  expect(fixture.refreshes).toBe(1);
  expect(fixture.calls.map((item) => item.account)).toEqual(["new-token"]);
});

it("never replays a 401 from the call itself, even with a refresh token", async () => {
  await signedIn(3600);
  fixture.answer = "unauthorized";
  expect(await call()).toMatchObject({ kind: "failed", text: "Rejected [redacted]" });
  expect(fixture.calls).toHaveLength(1);
  expect(fixture.refreshes).toBe(0);
});

it("renews once while refreshing tools", async () => {
  await signedIn(3600);
  fixture.reject = "expired-token";
  await change({ kind: "refresh" });
  expect(fixture.refreshes).toBe(1);
  expect(fixture.calls).toHaveLength(0);
});

it("keeps a sign-in through a temporary outage", async () => {
  await signedIn(0);
  fixture.refresh = "down";
  expect(await call()).toMatchObject({
    kind: "blocked",
    text: expect.stringMatching(/try again later/iu),
  });
  fixture.refresh = "ok";
  expect(await call()).toMatchObject({ kind: "success" });
});

it("ends a sign-in on invalid_grant", async () => {
  await signedIn(0);
  fixture.refresh = "invalid";
  expect(await call()).toMatchObject({
    kind: "blocked",
    why: "sign_in_failed",
    text: expect.stringMatching(/reconnect/iu),
  });
  expect((await server()).accounts.find((a) => a.owner.kind === "agent")?.status).toBe("reconnect");
});

it("bounds descriptions and stores a bounded input schema", async () => {
  fixture.description = "a".repeat(1500);
  await connect(agent, "test-key");
  const row = await unrestricted((tx) =>
    tx.connection.findFirstOrThrow({ where: { workspaceId, agentId } }),
  );
  expect(row.catalog).toMatchObject({
    tools: [{}, { description: "a".repeat(1000), inputSchema: { required: ["subject"] } }],
  });
  fixture.schema = "a".repeat(70_000);
  await expect(connect(agent, "test-key")).rejects.toThrow("server_unavailable");
});

it.each([
  ["an emoji at the limit", "a".repeat(999) + "📬 and more", "a".repeat(999)],
  ["half of one", "Send \ud83d mail.", "Send \ufffd mail."],
  ["NUL", "Send\0 mail.", "Send mail."],
])("keeps a tool that has %s in its description", async (_, description, kept) => {
  fixture.description = description;
  await connect(agent, "test-key");
  const { accounts } = await server();
  const account = accounts.find((it) => it.owner.kind === "agent");
  expect(account?.tools.map((it) => it.description)).toEqual(["Read mail.", kept]);
});

it.each([
  ["NUL", "Subject\0"],
  ["half a letter", "Subject \ud83d"],
])("refuses a server that has %s in a schema, which it would have to change", async (_, words) => {
  fixture.schema = words;
  const refused = await owner.call(api.toolServers.connect, target(), {
    ...(await binding(agent)),
    label: "Letters",
    requestId: randomUUID(),
    method: { kind: "key", key: "test-key" },
  });
  expect(refused.status).toBe(502);
  expect(await refused.json()).toEqual({ error: "server_unavailable" });
  expect((await server()).accounts).toHaveLength(1);
});

it("connects and calls a tool with the largest schema, and refuses one letter more", async () => {
  const schema = {
    type: "object",
    properties: { subject: { type: "string", description: "" } },
    required: ["subject"],
  };
  const room = 65_536 - Buffer.byteLength(JSON.stringify(schema));
  fixture.schema = "a".repeat(room + 1);
  await expect(connect(agent, "test-key")).rejects.toThrow("server_unavailable");
  // Measured without NUL it would fit, and then no call would ever go out.
  fixture.schema = "a".repeat(room) + "\0";
  await expect(connect(agent, "test-key")).rejects.toThrow("server_unavailable");
  fixture.schema = "a".repeat(room);
  await connect(agent, "test-key");
  // A changed schema is another tool, so someone chooses it again.
  await choose(agentId, ["read", "send"], 2);
  expect(await call({ ...work(), version: 3 })).toMatchObject({ kind: "success" });
});

it("returns a signed-out callback to sign-in", async () => {
  expect((await browser().send("GET", await start())).headers.get("location")).toContain(
    "/sign-in",
  );
});

it("distinguishes a changed definition, an outage and a stop before dispatch", async () => {
  const run = work();
  const ready = await proposal(run);
  const stop = new AbortController();
  fixture.description = "different";
  expect.soft(await call(run)).toMatchObject({
    kind: "blocked",
    why: "changed",
    text: expect.stringMatching(/changed/iu),
  });
  fixture.answer = "offline";
  expect.soft(await call(run)).toMatchObject({
    kind: "blocked",
    why: "unavailable",
    text: expect.stringMatching(/try again later/iu),
  });
  fixture.answer = "ok";
  fixture.description = "Send a letter.";
  // The last check, right before it goes out.
  expect.soft(await caller.call(run, ready, hello, signal(), async () => false)).toMatchObject({
    kind: "blocked",
    why: "changed",
  });
  expect(
    await caller.call(run, ready, hello, stop.signal, async () => {
      stop.abort();
      return true;
    }),
  ).toMatchObject({ kind: "blocked", text: expect.stringMatching(/not sent/iu) });
  expect(fixture.calls).toHaveLength(0);
});

it("does not block a send behind an unrelated shared workspace lock", async () => {
  await unrestricted(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM workspace WHERE id = ${workspaceId}::uuid FOR SHARE`;
    const outcome = call();
    await vi.waitFor(() => expect(fixture.calls).toHaveLength(1), { timeout: 2000 });
    await outcome;
  });
});

it("seals custom headers and redacts replies", async () => {
  await owner.ask(api.toolServers.remove, target(), null);
  await owner.ask(api.toolServers.add, target(), {
    name: "Mail",
    address: address + "/header",
    agentId: null,
    headers: { "x-api-key": "invisible-header", "x-region": 'west"bay' },
  });
  await connect(workspace, "team-key");
  const row = await unrestricted((tx) =>
    tx.mcpServer.findFirstOrThrow({ where: { workspaceId, id: serverId } }),
  );
  expect(JSON.stringify([row, await server()])).not.toContain("invisible-header");
  fixture.description = 'Use west"bay';
  await expect(connect(agent, "account-key")).rejects.toThrow("server_unavailable");
  fixture.description = "Send a letter.";
  fixture.answer = "header";
  expect(await call()).toMatchObject({
    kind: "success",
    text: '{"region":"[redacted]"}\nOK [redacted]',
  });
});

it("checks private account isolation before the tool list reaches settings", async () => {
  const [privateServer] = await owner.ask(
    api.toolServers.listOfAgent,
    { workspaceId, agentId: privateId },
    null,
  );
  expect(privateServer?.accounts).toEqual([]);
});

it.each(["expired", "issuer", "duplicate"])("rejects a callback with %s state", async (reason) => {
  const url = new URL(await start(), modelServer.origin);
  if (reason === "expired") {
    await unrestricted((tx) =>
      tx.oAuthAttempt.updateMany({ where: { workspaceId }, data: { expiresAt: new Date(0) } }),
    );
  }
  if (reason === "issuer") {
    url.searchParams.set("iss", "https://other.example");
  }
  if (reason === "duplicate") {
    url.searchParams.append("code", "second");
  }
  expect((await owner.send("GET", url.pathname + url.search)).headers.get("location")).toContain(
    "failed",
  );
  expect(fixture.exchanges).toBe(0);
});

it("rejects duplicate tool choices", async () => {
  const params = { workspaceId, agentId };
  const {
    newest: { tools },
  } = await owner.ask(api.agents.read, params, null);
  await expect(
    owner.ask(api.toolServers.setToolsOfAgent, params, { base: 2, tools: [...tools, ...tools] }),
  ).rejects.toThrow("changed_elsewhere");
});

it.each(["key", "client", "connected"])("discovers when to offer %s", async (kind) => {
  fixture.keyOnly = kind === "key";
  fixture.manual = kind === "client";
  fixture.guest = kind === "connected";
  expect(await discover(me)).toEqual({ kind });
});

it("returns an OAuth sign-in to the initiating skill in this workspace only", async () => {
  const skill = `/w/${workspaceId}/connections/skills/${randomUUID()}?view=agents`;
  const callback = await start(skill);
  expect((await owner.send("GET", callback)).headers.get("location")).toBe(
    skill + "&sign-in=connected",
  );
  for (const invalid of [
    "https://example.com" + skill,
    "//example.com" + skill,
    "/w/" + randomUUID() + "/skills",
    `/w/${workspaceId}/%2e%2e/other`,
    `/w/${workspaceId}/..\\other`,
  ]) {
    await expect(discover(me, null, invalid)).rejects.toThrow("invalid");
  }
});

it("returns a cancelled sign-in to private agent settings", async () => {
  const result = await discover(me, null, `/w/${workspaceId}/agents/${privateId}/settings/tools`);
  if (result.kind !== "authorize") {
    throw new Error("Missing redirect");
  }
  const url = new URL(result.url);
  const response = await owner.send(
    "GET",
    "/api/tool-oauth/callback?error=denied&state=" + url.searchParams.get("state"),
  );
  expect(response.headers.get("location")).toBe(
    "/w/" + workspaceId + "/agents/" + privateId + "/settings/tools?sign-in=failed",
  );
});

async function askMail(person: Person, name: string, id: string = agentId) {
  const thread = { workspaceId, conversationId: randomUUID() };
  const model =
    (await owner.ask(api.models.listChoices, { workspaceId }, null)).default ??
    (await pickModel(owner, workspaceId, "teammate"));
  await person.ask(api.conversations.ask, thread, {
    agentId: id,
    shared: false,
    files: [],
    question: "Use mail " + name,
    skills: [],
    model,
  });
  return thread;
}

it(
  "never repeats a mail call after the worker dies once the server accepted it",
  { timeout: 90_000 },
  async () => {
    await noticeLostWorkersAfter(3);
    fixture.answer = "silent";
    const worker = await startWorkerProcess();
    const thread = await askMail(owner, "read");
    await vi.waitFor(() => expect(fixture.calls).toHaveLength(1), { timeout: 10_000 });
    await worker.end("SIGKILL");
    fixture.answer = "ok";
    await startWorkerProcess();
    const result = await untilRun(owner, thread, "complete");
    expect(result.events.at(-1)).toMatchObject({
      text: expect.stringContaining("It may have worked"),
    });
    expect(fixture.calls).toHaveLength(1);
  },
);

const run = async (name: string, person = owner, id: string = agentId) => {
  const thread = await askMail(person, name, id);
  const result = await untilRun(person, thread, "complete");
  return { thread, result };
};
const approve = async (requestId: string, allowance: "once" | "always" = "once") =>
  owner.ask(api.requests.decide, { workspaceId, requestId }, { decision: "allow", allowance });

describe("connected tools in an agent run", () => {
  beforeAll(async () => serve());

  it("reads only advertised files through the account of the server chosen for this agent", async () => {
    expect(fixture.skillLists).toBe(0);
    fixture.skills = true;
    await connect(agent, "agent-key");
    expect(fixture.skillLists).toBe(2);
    await connect(me, "private-key");
    expect(fixture.skillReads).toEqual([]);
    expect(JSON.stringify(await server(alex))).not.toContain("personal-guide");
    expect((await run("guide", owner, privateId)).result.events.at(-1)).toMatchObject({
      text: "No server skill.",
    });
    await choose(privateId, ["read"]);
    const { result } = await run("guide", owner, privateId);
    expect(result.events.at(-1)).toMatchObject({
      text: expect.stringContaining("Outside information from Mail"),
    });
    expect(JSON.stringify(result.events)).toContain("See rates.md");
    expect((await run("rates")).result.events.at(-1)).toMatchObject({
      text: expect.stringContaining("Five stamps"),
    });
    expect((await run("missing")).result.events.at(-1)).toMatchObject({
      text: expect.stringContaining("not listed"),
    });
    expect(fixture.skillReads).toEqual([
      { uri: "skill://mail/personal-guide/SKILL.md", account: "private-key" },
      { uri: "skill://mail/postage/rates.md", account: "agent-key" },
    ]);
    fixture.changed = true;
    expect((await run("guide")).result.events.at(-1)).toMatchObject({
      text: expect.stringContaining("Could not verify"),
    });
    await change({ kind: "revoke" });
    expect((await run("guide")).result.events.at(-1)).toMatchObject({ text: "No server skill." });
  });

  it("checks the acting account and enabled tools on a slash start and load_skill", async () => {
    const id = randomUUID();
    const [made] = await owner.ask(
      api.skills.install,
      { workspaceId },
      {
        audience: { kind: "team" },
        servers: [],
        skills: [{ id, path: "", base: null }],
        from: upload({
          "SKILL.md":
            "---\nname: letters\ndescription: Write letters\nrequires: [Mail]\n---\nPost the letter.",
        }),
      },
    );
    expect(made?.requires).toEqual(["Mail"]);
    const model = await pickModel(owner, workspaceId, "skilled");
    const names = (id: string, visitor = alex) =>
      visitor.ask(api.agentTools.listSkillServers, { workspaceId, agentId: id }, null);
    const messages = async (agentId: string, start: boolean) => {
      const question = (start ? "/letters" : "load letters") + " for " + randomUUID();
      const thread = { workspaceId, conversationId: randomUUID() };
      await owner.ask(api.conversations.ask, thread, {
        files: [],
        agentId,
        model,
        question,
        shared: false,
        skills: start ? [id] : [],
      });
      await untilRun(owner, thread, "complete");
      const text = JSON.stringify(requestsAbout(question).map((item) => item.body));
      expect(text).toContain("Post the letter.");
      return text;
    };
    expect(
      (await owner.ask(api.skills.read, { workspaceId, skillId: id }, null)).newest.details,
    ).toEqual([]);
    expect(await names(agentId)).toEqual([{ name: "Mail", state: "ready" }]);
    expect(await messages(agentId, true)).not.toContain("Needs Mail");
    expect(await messages(privateId, true)).toContain("Needs Mail");
    expect(await messages(privateId, false)).toContain("Needs Mail");
    const question = "load letters for " + randomUUID();
    const held = holdAnswer(question);
    const thread = { workspaceId, conversationId: randomUUID() };
    try {
      await owner.ask(api.conversations.ask, thread, {
        files: [],
        agentId: privateId,
        model,
        question,
        shared: false,
        skills: [],
      });
      await held.entered;
      await connect(me, "private-key");
    } finally {
      held.release();
    }
    await untilRun(owner, thread, "complete");
    const pinned = JSON.stringify(requestsAbout(question).map((item) => item.body));
    expect(pinned).toContain("Needs Mail. Ask the person to connect it.");
    expect(await names(privateId, owner)).toEqual([{ name: "Mail", state: "choose" }]);
    expect(await messages(privateId, false)).toContain(
      "Needs Mail. Ask an agent editor to choose its tools.",
    );
    expect(await messages(privateId, true)).toContain(
      "Needs Mail. Ask an agent editor to choose its tools.",
    );
    await choose(privateId, ["read"]);
    expect(await names(privateId, owner)).toEqual([{ name: "Mail", state: "ready" }]);
    expect(await messages(privateId, false)).not.toContain("Needs Mail");
    expect(await messages(privateId, true)).not.toContain("Needs Mail");
    expect(await names(privateId)).toEqual([{ name: "Mail", state: "connect" }]);
    await owner.ask(
      api.agentTools.set,
      { workspaceId, agentId: privateId, tool: aliasOf(serverId, "read") },
      { base: "on", rule: "off" },
    );
    expect(await names(privateId, owner)).toEqual([{ name: "Mail", state: "choose" }]);
    expect(await messages(privateId, true)).toContain("choose its tools");
    await connect(agent, "agent-key");
    await change({ kind: "revoke" });
    expect(await names(agentId)).toEqual([{ name: "Mail", state: "connect" }]);
    expect(await messages(agentId, false)).toContain(
      "Needs Mail. Ask an agent editor to connect it.",
    );
  });

  it("hides server skills when every tool is off", async () => {
    fixture.skills = true;
    await connect(agent, "agent-key");
    const settings = await owner.ask(api.agentTools.list, { workspaceId, agentId }, null);
    const mail = settings.filter((it) => it.title.startsWith("Mail · "));
    expect(mail).toHaveLength(2);
    for (const { tool, rule } of mail) {
      await owner.ask(
        api.agentTools.set,
        { workspaceId, agentId, tool },
        { base: rule, rule: "off" },
      );
    }
    const start = modelServer.requests.length;
    expect((await run("guide")).result.events.at(-1)).toMatchObject({ text: "No server skill." });
    expect(JSON.stringify(modelServer.requests.slice(start).map((it) => it.body))).not.toContain(
      "postage@",
    );
  });

  it("reads JSON-escaped text within the announced file size", async () => {
    fixture.skills = true;
    fixture.answer = "escaped";
    await connect(agent, "agent-key");
    expect((await run("guide")).result.events.at(-1)).toMatchObject({
      text: expect.stringContaining("See rates.md for postage.信"),
    });
    expect(
      (await server()).accounts.find((it) => it.owner.kind === "agent")?.skillProblem,
    ).toBeNull();
  });

  it("bounds a resource reply by its advertised file size even with extra metadata", async () => {
    fixture.skills = true;
    await connect(agent, "agent-key");
    fixture.answer = "huge-resource";
    expect((await run("guide")).result.events.at(-1)).toMatchObject({
      text: expect.stringContaining("Could not verify"),
    });
    expect(fixture.skillReads).toHaveLength(1);
  });

  it("keeps connected tools when the agent changes and undoes its own settings", async () => {
    const model = await pickModel(owner, workspaceId, "learner");
    const params = { workspaceId, agentId };
    const current = async () => (await owner.ask(api.agents.read, params, null)).newest;
    const { tools } = await current();
    expect(tools).toHaveLength(2);
    const thread = { workspaceId, conversationId: randomUUID() };
    await owner.ask(api.conversations.ask, thread, {
      agentId,
      model,
      shared: true,
      files: [],
      skills: [],
      question: doing(
        {
          name: "change_own_settings",
          input: {
            instructions: [{ old: "Prepare mail", new: "Prepare the letters" }],
            reason: "Asked to change it",
          },
        },
        { name: aliasOf(serverId, "read"), input: { subject: "May" } },
      ),
    });
    const { events } = await untilRun(owner, thread, "complete");
    const [lesson] = lessonsIn(events);
    expect(lesson).toMatchObject({ change: { of: "settings", from: 2, to: 3 } });
    expect(await current()).toMatchObject({ tools, instructions: "Prepare the letters" });
    expect(fixture.calls).toEqual([{ name: "read", account: "team-key" }]);
    expect((await undo(owner, thread, lesson?.position)).status).toBe(200);
    expect(await current()).toMatchObject({ tools, instructions: "Prepare mail" });
  });

  it("keeps a loaded server skill read-only during learning", async () => {
    fixture.skills = true;
    await connect(agent, "agent-key");
    const model = await pickModel(owner, workspaceId, "learner");
    const ask = async (question: string) => {
      const thread = { workspaceId, conversationId: randomUUID() };
      await owner.ask(api.conversations.ask, thread, {
        agentId,
        model,
        shared: true,
        files: [],
        skills: [],
        question,
      });
      return untilRun(owner, thread, "complete");
    };
    const question = "Which server skills? " + randomUUID();
    await ask(question);
    const name =
      /postage@[a-f0-9]+/u.exec(JSON.stringify(requestsAbout(question)[0]?.body))?.[0] ?? "";
    expect(name).toMatch(/^postage@/u);
    const { events } = await ask(doing(loading(name), changing(name, "postage", "mail")));
    expect(fixture.skillReads).toHaveLength(1);
    expect(lessonsIn(events)).toEqual([]);
    expect(await owner.ask(api.skills.list, { workspaceId }, null)).toEqual([]);
  });

  it("keeps local skills and the last list when a server is away", async () => {
    fixture.skills = true;
    await connect(agent, "agent-key");
    await addSkill(owner, workspaceId, "report");
    fixture.answer = "offline";
    await expect(change({ kind: "refresh" })).rejects.toThrow("server_unavailable");
    expect((await server()).accounts.find((a) => a.owner.kind === "agent")).toMatchObject({
      skills: [{ name: "postage" }],
      skillProblem: expect.stringContaining("unavailable"),
    });
    expect(await owner.ask(api.skills.list, { workspaceId }, null)).toMatchObject([
      { name: "report" },
    ]);
    fixture.answer = "ok";
    expect((await run("guide")).result.events.at(-1)).toMatchObject({
      text: expect.stringContaining("See rates.md"),
    });
    expect(
      (await server()).accounts.find((a) => a.owner.kind === "agent")?.skillProblem,
    ).toBeNull();
  });

  it("keeps the answer after one failed progress write", async () => {
    fixture.answer = "late";
    await unrestricted(async (tx) => {
      await tx.$executeRaw`CREATE SEQUENCE IF NOT EXISTS lost_heartbeat`;
      await tx.$executeRaw`ALTER SEQUENCE lost_heartbeat RESTART`;
      await tx.$executeRaw`CREATE OR REPLACE FUNCTION refuse_heartbeat() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $$
      BEGIN
        IF nextval('lost_heartbeat')=1 THEN RAISE EXCEPTION 'Lost heartbeat'; END IF;
        RETURN NEW;
      END $$`;
      await tx.$executeRaw`CREATE TRIGGER refuse_heartbeat BEFORE UPDATE ON run FOR EACH ROW
        WHEN (NEW.draft -> 'doing' ->> 'title' IS NOT NULL) EXECUTE FUNCTION refuse_heartbeat()`;
    });
    try {
      const { result } = await run("read");
      expect(result.events).toContainEqual(
        expect.objectContaining({
          kind: "result",
          change: expect.objectContaining({ status: "success" }),
        }),
      );
      expect(fixture.calls).toHaveLength(1);
    } finally {
      await unrestricted(async (tx) => {
        await tx.$executeRaw`DROP TRIGGER refuse_heartbeat ON run`;
        await tx.$executeRaw`DROP FUNCTION refuse_heartbeat()`;
        await tx.$executeRaw`DROP SEQUENCE lost_heartbeat`;
      });
    }
  });

  it("checks the account again after discovery and before dispatch", async () => {
    fixture.onList = async () => {
      await connect(workspace, "other-key");
    };
    const { result } = await run("read");
    expect(fixture.calls).toEqual([]);
    expect(result.events).toContainEqual(
      expect.objectContaining({
        kind: "result",
        change: expect.objectContaining({ status: "blocked" }),
      }),
    );
  });

  it("keeps search when a tool is switched off mid-run", async () => {
    fixture.schema = "a".repeat(22_000);
    await connect(workspace, "team-key");
    const tools = (await server()).accounts[0]?.tools.map((item) => ({ ...item, serverId })) ?? [];
    await owner.ask(api.toolServers.setToolsOfAgent, { workspaceId, agentId }, { base: 2, tools });
    modelServer.holdNext(
      ({ tools }) => tools.some((it) => it.function.name === "mcp_search"),
      async () => {
        await owner.ask(
          api.agentTools.set,
          { workspaceId, agentId, tool: aliasOf(serverId, "send") },
          { base: "ask", rule: "off" },
        );
      },
    );
    const first = modelServer.requests.length;
    await run("read");
    const requests = modelServer.requests
      .slice(first)
      .filter((item) => JSON.stringify(item.body).includes("Use mail read"));
    expect(requests.length).toBeGreaterThanOrEqual(2);
    for (const request of requests) {
      expect(request.body).toMatchObject({
        tools: expect.arrayContaining([
          expect.objectContaining({ function: expect.objectContaining({ name: "mcp_search" }) }),
        ]),
      });
    }
    expect(fixture.calls).toEqual([{ name: "read", account: "team-key" }]);
  });

  it("shortens a large reply on a card and behind the step while the model reads on", async () => {
    fixture.answer = "large";
    const { thread, result } = await run("send");
    await approve(result.requests[0]?.id ?? "");
    const done = await untilRun(owner, thread, "complete");
    const onCard = done.requests[0]?.result;
    expect(onCard?.length).toBeLessThan(20_100);
    expect(onCard).toContain("20,000");
    expect(JSON.stringify(done).length).toBeLessThan(30_000);
    const direct = await run("read");
    const position = direct.result.events.find((event) => event.kind === "result")?.position;
    const reply = await owner.ask(
      api.conversations.readStepResults,
      { ...direct.thread, position: String(position) },
      null,
    );
    expect(reply.results[0]?.length).toBeLessThan(20_100);
    expect(reply.results[0]).toContain("20,000");
    expect(direct.result.events.at(-1)).toMatchObject({
      text: expect.stringContaining("Response cut short"),
    });
    expect(fixture.calls).toHaveLength(2);
  });

  it("distinguishes an uncertain result from a server reply", async () => {
    fixture.answer = "drop";
    const { result, thread } = await run("send");
    await approve(result.requests[0]?.id ?? "");
    const done = await untilRun(owner, thread, "complete");
    expect(done.requests[0]).toMatchObject({
      connected: "unknown",
      isDone: false,
      result: "Sent. No answer came back, so it may have worked.",
    });
  });

  it("separates account details from arguments and puts required fields first", async () => {
    const model = await pickModel(owner, workspaceId, "teammate");
    const input = {
      subject: "May",
      Server: "Evil",
      Tool: "other",
      a: true,
      b: "Yes",
      c: ["a", "b"],
      n: 1,
      s: "1",
    };
    const thread = { workspaceId, conversationId: randomUUID() };
    await owner.ask(api.conversations.ask, thread, {
      agentId,
      shared: false,
      files: [],
      skills: [],
      model,
      question: "Calls: " + JSON.stringify([{ name: aliasOf(serverId, "send"), input }]),
    });
    const waiting = await untilRun(owner, thread, "complete");
    const requestId = waiting.requests[0]?.id ?? "";
    const content = await owner.ask(api.requests.readContent, { workspaceId, requestId }, null);
    expect(content).toMatchObject({
      kind: "connected",
      account: "Workspace default",
      label: "workspace mailbox",
      fields: [
        { name: "subject", value: "May" },
        { name: "Server", value: "Evil" },
        { name: "Tool", value: "other" },
        { name: "a", value: "true" },
        { name: "b", value: "Yes" },
        { name: "c", value: '["a","b"]' },
        { name: "n", value: "1", isText: false },
        { name: "s", value: "1", isText: true },
      ],
    });
  });

  it("shares one refresh between two runs", async () => {
    await signedIn(0);
    await pickModel(owner, workspaceId, "teammate");
    await Promise.all([run("read"), run("read", alex)]);
    expect(fixture.refreshes).toBe(1);
    expect(fixture.calls.map((it) => it.account)).toEqual(["new-token", "new-token"]);
  });

  it("uses only the acting account, even in Only me, and names a revoked override", async () => {
    await connect(me, "private-key");
    await connect(me, "reader-key", alex);
    await choose(privateId, ["read"]);
    await alex.ask(api.agents.update, { workspaceId, agentId: privateId }, { version: 2 });
    await run("read", owner, privateId);
    await run("read", alex, privateId);
    await run("read");
    await connect(agent, "agent-key");
    await run("read", alex);
    await change({ kind: "revoke" });
    const { result } = await run("read");
    expect(result.events.at(-1)).toMatchObject({ text: expect.stringContaining("agent mailbox") });
    expect(fixture.calls.map((it) => it.account)).toEqual([
      "private-key",
      "reader-key",
      "team-key",
      "agent-key",
    ]);
  });

  it("shows all fields, remembers an approval and respects Off afterwards", async () => {
    const params = { workspaceId, agentId };
    const settings = await owner.ask(api.agentTools.list, params, null);
    const send = settings.find((it) => it.title === "Mail · send");
    expect(send?.rule).toBe("ask");
    expect(settings.find((it) => it.title === "Mail · read")?.rule).toBe("on");
    const { thread, result } = await run("send");
    const requestId = result.requests[0]?.id ?? "";
    expect(fixture.calls).toHaveLength(0);
    expect((await owner.ask(api.inbox.list, { workspaceId }, null)).waiting).toMatchObject([
      { card: { id: requestId, connected: null, title: "Mail · send" } },
    ]);
    expect(await owner.ask(api.requests.readContent, { workspaceId, requestId }, null)).toEqual({
      kind: "connected",
      account: "Workspace default",
      label: "workspace mailbox",
      fields: [
        { name: "subject", value: "May figures", isText: true },
        { name: "copies", value: '["Finance","Sales"]', isText: false },
        { name: "draft", value: "false", isText: false },
      ],
    });
    await approve(requestId, "always");
    expect((await untilRun(owner, thread, "complete")).requests[0]).toMatchObject({
      result: "Delivered",
      isDone: true,
    });
    await run("send");
    expect(fixture.calls).toHaveLength(2);
    await owner.ask(
      api.agentTools.set,
      { ...params, tool: send?.tool ?? "" },
      { base: "ask", rule: "off" },
    );
    expect((await run("send")).result.events.at(-1)).toMatchObject({
      text: expect.stringContaining("Unavailable"),
    });
    expect(fixture.calls).toHaveLength(2);
  });

  it("asks again for the same action on another server", async () => {
    const { thread, result } = await run("send");
    await approve(result.requests[0]?.id ?? "", "always");
    await untilRun(owner, thread, "complete");
    const other = { workspaceId, serverId: randomUUID() };
    await owner.ask(api.toolServers.add, other, {
      name: "Sales",
      address,
      agentId: null,
      headers: {},
    });
    await owner.ask(api.toolServers.connect, other, {
      owner: workspace,
      returnTo: `/w/${workspaceId}/connections/mcp-servers`,
      revision: null,
      label: "Sales mailbox",
      requestId: randomUUID(),
      method: { kind: "key", key: "sales-key" },
    });
    const servers = await owner.ask(api.toolServers.listOfAgent, { workspaceId, agentId }, null);
    const tools = servers
      .find((item) => item.id === other.serverId)
      ?.accounts[0]?.tools.map((item) => ({ ...item, serverId: other.serverId }));
    await owner.ask(
      api.toolServers.setToolsOfAgent,
      { workspaceId, agentId },
      { base: 2, tools: tools ?? [] },
    );
    expect((await run("send")).result.requests[0]).toMatchObject({
      title: "Sales · send",
      tool: "Sales · send",
    });
    expect(fixture.calls).toEqual([{ name: "send", account: "team-key" }]);
  });

  it.each(["tool", "account", "off", "removed"])(
    "blocks an old approval after a change to %s",
    async (what) => {
      const { thread, result } = await run("send");
      const params = { workspaceId, agentId };
      if (what === "tool") {
        fixture.description = "Changed";
      }
      if (what === "account") {
        await connect(workspace, "another-key");
      }
      if (what === "removed") {
        await owner.ask(api.toolServers.remove, target(), null);
      }
      if (what === "off") {
        const tools = await owner.ask(api.agentTools.list, params, null);
        const tool = tools.find((it) => it.title === "Mail · send")?.tool ?? "";
        await owner.ask(api.agentTools.set, { ...params, tool }, { base: "ask", rule: "off" });
      }
      await approve(result.requests[0]?.id ?? "");
      const done = await untilRun(owner, thread, "complete");
      expect(done.requests[0]).toMatchObject({
        isDone: false,
        result: expect.stringMatching(/changed|off|no longer|not sent/iu),
      });
      expect(fixture.calls).toEqual([]);
    },
  );

  it("keeps the offered tools but never switches accounts while the model writes", async () => {
    modelServer.holdNext(
      ({ tools }) => tools.some((it) => it.function.name.startsWith("mcp_read_")),
      async () => {
        await connect(agent, "reader-key");
      },
    );
    const first = modelServer.requests.length;
    const { result } = await run("read");
    expect(fixture.calls).toHaveLength(0);
    expect(result.events.at(-1)).toMatchObject({
      text: expect.stringContaining("account or tool changed"),
    });
    const requests = modelServer.requests
      .slice(first)
      .filter((it) => JSON.stringify(it.body).includes("Use mail read"));
    expect(requests).toHaveLength(2);
    for (const request of requests) {
      expect(JSON.stringify(request.body)).toContain("mcp_send_");
    }
    await run("read");
    expect(fixture.calls).toEqual([{ name: "read", account: "reader-key" }]);
  });

  it("searches 200 tools, pins the list, and asks only for the chosen action", async () => {
    fixture.count = 200;
    await connect(workspace, "team-key");
    const tools = (await server()).accounts[0]?.tools.map((item) => ({ ...item, serverId })) ?? [];
    await owner.ask(api.toolServers.setToolsOfAgent, { workspaceId, agentId }, { base: 2, tools });
    await addSkill(owner, workspaceId, "mail-merge", { body: "Find mail_199 with mcp_search." });
    const { thread, result } = await run("mail_199");
    expect(result.requests[0]?.title).toBe("Mail · mail_199");
    expect(fixture.calls).toHaveLength(0);
    const requests = requestsAbout("Use mail mail_199");
    expect(JSON.stringify(requests.at(-1)?.body)).toContain("Find mail_199 with mcp_search.");
    expect(requests.length).toBeGreaterThanOrEqual(4);
    for (const request of requests) {
      const body = JSON.stringify(request.body);
      expect(body).toContain("mcp_search");
      expect(body).toContain("mcp_call");
      expect(body).not.toContain("team-key");
      expect(body).not.toContain("mail_198");
    }
    await approve(result.requests[0]?.id ?? "");
    await untilRun(owner, thread, "complete");
    expect(fixture.calls).toEqual([{ name: "mail_199", account: "team-key" }]);
  });

  it.each([
    ["drop", "It may have worked"],
    ["image", "Image omitted"],
    ["large", "Use read_step"],
    ["error", "Refused [redacted]"],
    ["unauthorized", "Reconnect Mail"],
  ])("handles %s without repeating the call", async (answer, expected) => {
    fixture.answer = answer;
    const { result } = await run("read");
    expect(result.events).toContainEqual(
      expect.objectContaining({
        kind: "result",
        change: expect.objectContaining({ kind: "connected" }),
      }),
    );
    const sent = requestsAbout("Use mail read").at(-1)?.body;
    const told = JSON.stringify(
      toModel.parse(sent).messages.find(({ role }) => role === "tool")?.content,
    );
    expect(told).toContain(expected);
    expect(result.events.at(-1)).toMatchObject({
      text: expect.stringContaining(answer === "large" ? "Response cut short" : expected),
    });
    // A long result comes in parts, whatever else the request has.
    expect(told.length).toBeLessThan(21_000);
    expect(JSON.stringify(sent)).not.toContain("team-key");
    expect(fixture.calls).toHaveLength(1);
  });

  it("stops a silent call and keeps its uncertain outcome", async () => {
    fixture.answer = "silent";
    const thread = await askMail(owner, "read");
    await vi.waitFor(() => expect(fixture.calls).toHaveLength(1), { timeout: 10_000 });
    await vi.waitFor(
      async () =>
        expect((await read(owner, thread)).run.draft?.doing).toEqual({
          title: "Mail · read",
          progress: null,
        }),
      { timeout: 5000 },
    );
    await stop(owner, thread);
    await vi.waitFor(
      async () =>
        expect((await read(owner, thread)).events).toContainEqual(
          expect.objectContaining({
            kind: "result",
            change: expect.objectContaining({ status: "unknown" }),
          }),
        ),
      { timeout: 5000 },
    );
    expect(fixture.calls).toHaveLength(1);
  });
});
