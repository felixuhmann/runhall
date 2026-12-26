import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { endpoints } from "@company/shared";
import type { ToolOwner } from "@company/shared";
import { afterAll, beforeAll, beforeEach, expect, it, vi, onTestFinished } from "vite-plus/test";
import { openToolCaller } from "../src/controllers/tool-calls.ts";
import { env, found, join, modelServer, options, person, unrestricted } from "./harness.ts";
import type { Person } from "./harness.ts";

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
  const [saved] = await visitor.ask(endpoints.toolServers, { workspaceId }, null);
  if (!saved) {
    throw new Error("Missing server");
  }
  return saved;
}
async function binding(scope: ToolOwner, visitor = owner) {
  const saved = await server(visitor);
  return {
    owner: scope,
    serverRevision: saved.revision,
    revision: saved.accounts.find((item) => item.owner.kind === scope.kind)?.revision ?? null,
  };
}
async function connect(scope: ToolOwner, key: string, visitor = owner) {
  return visitor.ask(endpoints.connectAccount, target(), {
    ...(await binding(scope, visitor)),
    label: scope.kind + " mailbox",
    requestId: randomUUID(),
    method: { kind: "key", key },
  });
}
async function choose(id: string, names: Array<string>) {
  const [saved] = await owner.ask(endpoints.agentServers, { workspaceId, agentId: id }, null);
  if (!saved) {
    throw new Error("Missing server");
  }
  const source = saved.accounts.find((row) => row.owner.kind !== "workspace") ?? saved.accounts[0];
  if (!source) {
    throw new Error("Missing account");
  }
  const tools = source.tools
    .filter((tool) => names.includes(tool.name))
    .map((tool) => ({ ...tool, serverId, serverRevision: saved.revision }));
  return owner.ask(endpoints.setAgentTools, { workspaceId, agentId: id }, { base: 1, tools });
}
const work = (id: string, user = owner.id, privateTo: string | null = null): AgentWork => ({
  ...target(),
  agentId: id,
  version: 2,
  reader: id === agentId ? { agentId, privateTo } : { userId: user },
});
const prepare = (run: AgentWork, name = "send") => caller.prepare(run, name);
async function call(run: AgentWork, name = "send") {
  const request = await prepare(run, name);
  if (request.kind === "blocked") {
    return request;
  }
  return caller.call(
    run,
    request,
    { subject: "Hello" },
    new AbortController().signal,
    async () => true,
  );
}

beforeAll(async () => {
  owner = await person("Mira");
  alex = await person("Alex");
});

beforeEach(async () => {
  Object.assign(fixture, {
    calls: [],
    refreshes: 0,
    exchanges: 0,
    registrations: 0,
    blocked: 0,
    discovery: "modern",
    answer: "ok",
    count: 2,
    description: "Send a letter.",
    loop: false,
    refresh: "ok",
    issuer: "",
    headers: true,
  });
  workspaceId = await found(owner);
  await join(owner, workspaceId, alex);
  for (const id of [privateId, agentId]) {
    await owner.ask(
      endpoints.createAgent,
      { workspaceId, agentId: id },
      {
        name: "Mail",
        instructions: "Prepare mail",
        face: "📬",
        model: null,
        access: id === agentId ? { kind: "public", reads: [], edits: [] } : { kind: "private" },
      },
    );
  }
  await owner.ask(
    endpoints.shareAgent,
    { workspaceId, agentId: privateId },
    { userIds: [alex.id] },
  );
  await owner.ask(endpoints.addServer, target(), { name: "Mail", address });
  await connect(workspace, "team-key");
  await choose(agentId, ["read", "send"]);
});

it("checks membership and management before visiting addresses, and isolates private origins", async () => {
  const params = { workspaceId, serverId: randomUUID() };
  expect((await alex.call(endpoints.addServer, params, { name: "Other", address })).status).toBe(
    403,
  );
  expect(
    (
      await owner.call(endpoints.addServer, params, {
        name: "Other",
        address: "https://127.0.0.1/mail",
      })
    ).status,
  ).toBe(502);
  expect(
    (
      await alex.call(endpoints.connectAccount, target(), {
        ...(await binding(agent)),
        label: "Agent",
        requestId: randomUUID(),
        method: { kind: "key", key: "x" },
      })
    ).status,
  ).toBe(403);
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
  await alex.ask(endpoints.updateAgent, { workspaceId, agentId: privateId }, { version: 2 });
  expect(await prepare(work(privateId), "read")).toMatchObject({ rule: "on" });
  expect(await prepare(work(agentId))).toMatchObject({ rule: "ask" });
  expect(await call(work(privateId), "mail_199")).toMatchObject({ kind: "success" });
  expect(await call(work(privateId, alex.id))).toMatchObject({ kind: "blocked" });
  expect(await call(work(privateId, alex.id), "read")).toMatchObject({ kind: "success" });
  expect(await call(work(agentId))).toMatchObject({ kind: "success" });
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
  const run = work(agentId);
  await connect(agent, "original-key");
  const old = await prepare(run);
  if (old.kind !== "ready") {
    throw new Error("No tool");
  }
  const before = fixture.calls.length;
  await connect(agent, "new-key");
  expect(
    await caller.call(
      run,
      old,
      { subject: "Hello" },
      new AbortController().signal,
      async () => true,
    ),
  ).toMatchObject({ kind: "blocked" });
  fixture.description = "Changed";
  expect(await call(run)).toMatchObject({ kind: "blocked" });
  fixture.description = "Send a letter.";
  fixture.count = 1;
  expect(await call(run)).toMatchObject({ kind: "blocked" });
  fixture.count = 2;
  await owner.ask(endpoints.changeAccount, target(), {
    ...(await binding(agent)),
    revision: (await binding(agent)).revision ?? "",
    action: { kind: "revoke" },
  });
  expect(await call(run)).toMatchObject({
    kind: "blocked",
    text: expect.stringContaining("agent mailbox"),
  });
  expect(fixture.calls).toHaveLength(before);
  await owner.ask(endpoints.changeAccount, target(), {
    ...(await binding(agent)),
    revision: (await binding(agent)).revision ?? "",
    action: { kind: "inherit", workspaceRevision: (await binding(workspace)).revision },
  });
  expect(await call(run)).toMatchObject({ kind: "success" });
  expect(fixture.calls.at(-1)?.account).toBe("team-key");
});

async function start() {
  const answer = await owner.ask(endpoints.connectAccount, target(), {
    ...(await binding(agent)),
    requestId: randomUUID(),
    label: "OAuth",
    method: { kind: "oauth", clientId: null },
  });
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
  const callback = await start();
  expect((await owner.send("GET", callback)).headers.get("location")).toContain("connected");
  fixture.refresh = "lost";
  expect(await call(work(agentId))).toMatchObject({ kind: "blocked" });
  expect(await call(work(agentId))).toMatchObject({
    kind: "blocked",
    text: expect.stringContaining("OAuth"),
  });
  expect(fixture.calls).toEqual([]);
  expect(fixture.refreshes).toBe(1);
});

it("will not spend a rotating token again after the worker dies", async () => {
  const callback = await start();
  expect((await owner.send("GET", callback)).headers.get("location")).toContain("connected");
  fixture.refresh = "hang";
  const worker = spender();
  await vi.waitFor(() => expect(fixture.refreshes).toBe(1), { timeout: 15_000 });
  worker.child.kill("SIGKILL");
  await worker.exit;
  await unrestricted((tx) =>
    tx.connection.updateMany({ where: { workspaceId, agentId }, data: { startedAt: new Date(0) } }),
  );
  expect(await call(work(agentId))).toMatchObject({ kind: "blocked" });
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
  expect(await call(work(agentId))).toMatchObject({ kind: "failed" });
  expect(fixture.calls).toEqual([{ name: "send", account: "replacement-key" }]);
  const row = (await server()).accounts.find((item) => item.owner.kind === "agent");
  expect(row).toMatchObject({ status: "reconnect", scopes: ["mail.send"] });
  const registrations = fixture.registrations;
  const retry = await owner.ask(endpoints.connectAccount, target(), {
    ...(await binding(agent)),
    requestId: randomUUID(),
    label: "OAuth",
    method: { kind: "oauth", clientId: "runhall" },
  });
  expect(retry).toMatchObject({ kind: "authorize", scopes: ["mail.read", "mail.send"] });
  expect(fixture.registrations).toBe(registrations);
  const redirect = { workspaceId, serverId: randomUUID() };
  await owner.ask(endpoints.addServer, redirect, {
    name: "Redirect",
    address: modelServer.origin + "/redirect",
  });
  const all = await owner.ask(endpoints.toolServers, { workspaceId }, null);
  const serverRevision = all.find((item) => item.id === redirect.serverId)?.revision ?? "";
  await expect(
    owner.ask(endpoints.connectAccount, redirect, {
      serverRevision,
      owner: me,
      revision: null,
      label: "Me",
      requestId: randomUUID(),
      method: { kind: "oauth", clientId: null },
    }),
  ).rejects.toThrow("sign_in_failed");
  expect(fixture.blocked).toBe(0);
});

it("does not repeat a dispatch, limits replies, propagates progress and stops", async () => {
  await connect(agent, "new-token");
  const run = work(agentId);
  const before = fixture.calls.length;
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
  const brief = openToolCaller({ ...options, limits: { toolSilence: 300 } });
  onTestFinished(brief.close);
  const ready = await prepare(run);
  if (ready.kind !== "ready") {
    throw new Error("Missing tool");
  }
  const controller = new AbortController();
  const send = (target: typeof caller, signal = new AbortController().signal) =>
    target.call(
      run,
      ready,
      { subject: "Hello" },
      signal,
      async () => true,
      (n) => progress.push(n),
    );
  expect(await send(brief)).toMatchObject({ kind: "success" });
  expect(progress).toContain(5);
  fixture.answer = "silent";
  expect(await send(brief)).toMatchObject({ kind: "unknown" });
  expect(fixture.calls).toHaveLength(before + 7);
  const stopped = send(caller, controller.signal);
  await vi.waitFor(() => expect(fixture.calls).toHaveLength(before + 8));
  controller.abort();
  expect(await stopped).toMatchObject({ kind: "unknown" });
  fixture.answer = "progress";
  const bounded = openToolCaller({ ...options, limits: { toolTotal: 240 } });
  onTestFinished(bounded.close);
  expect(await send(bounded)).toMatchObject({ kind: "unknown" });
});

it("uses the legacy session, refuses incomplete lists, and deletes grants with their owners", async () => {
  fixture.discovery = "legacy";
  await connect(agent, "legacy-key");
  expect(await call(work(agentId))).toMatchObject({ kind: "success" });
  expect(fixture.headers).toBe(true);
  fixture.loop = true;
  await expect(connect(agent, "loop-key")).rejects.toThrow("server_unavailable");
  fixture.loop = false;
  await connect(me, "reader-key", alex);
  expect(
    await unrestricted((tx) => tx.connection.count({ where: { workspaceId, userId: alex.id } })),
  ).toBe(1);
  await owner.ask(endpoints.removeMember, { workspaceId, userId: alex.id }, null);
  expect(
    await unrestricted((tx) => tx.connection.count({ where: { workspaceId, userId: alex.id } })),
  ).toBe(0);
  await owner.ask(endpoints.removeServer, target(), { revision: (await server()).revision });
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
  const current = await owner.ask(endpoints.agent, params, null);
  const next = await owner.ask(endpoints.saveAgent, params, {
    base: { name: current.name, face: current.face, version: 2 },
    name: current.name,
    face: current.face,
    model: null,
    instructions: "New job",
  });
  expect(next.newest.tools).toEqual(current.newest.tools);
  const removed = await owner.ask(endpoints.setAgentTools, params, { base: 3, tools: [] });
  expect(removed.newest.number).toBe(4);
  expect(
    (await owner.ask(endpoints.setAgentTools, params, { base: 3, tools: [] })).newest.number,
  ).toBe(4);
  await expect(
    owner.ask(endpoints.setAgentTools, params, { base: 3, tools: current.newest.tools }),
  ).rejects.toThrow("changed_elsewhere");
  const restored = await owner.ask(endpoints.restoreAgent, { ...params, number: "2" }, { base: 4 });
  expect(restored.newest.tools).toEqual(current.newest.tools);
  expect(restored.newest.instructions).toBe(current.newest.instructions);
});

it("requires valid arguments and a committed send decision", async () => {
  const run = work(agentId);
  const ready = await prepare(run);
  if (ready.kind !== "ready") {
    throw new Error("Missing tool");
  }
  let claims = 0;
  const stop = new AbortController();
  const decide = async () => {
    claims++;
    return false;
  };
  expect(await caller.call(run, ready, {}, stop.signal, decide)).toMatchObject({
    kind: "blocked",
  });
  expect(claims).toBe(0);
  expect(await caller.call(run, ready, { subject: "Hello" }, stop.signal, decide)).toMatchObject({
    kind: "blocked",
  });
  expect(claims).toBe(1);
  expect(fixture.calls).toEqual([]);
});

it("recognizes a repeated sign-in, refreshes the catalog and pins the original server", async () => {
  const input = {
    ...(await binding(agent)),
    requestId: randomUUID(),
    label: "Public",
    method: { kind: "none" } as const,
  };
  await owner.ask(endpoints.connectAccount, target(), input);
  const lists = fixture.lists;
  await owner.ask(endpoints.connectAccount, target(), input);
  expect(fixture.lists).toBe(lists);
  const run = work(agentId);
  expect(await call(run)).toMatchObject({ kind: "success" });
  expect(fixture.calls).toEqual([{ name: "send", account: "guest" }]);
  const grant = await binding(agent);
  fixture.count = 1;
  await owner.ask(endpoints.changeAccount, target(), {
    ...grant,
    revision: grant.revision ?? "",
    action: { kind: "refresh" },
  });
  expect(await prepare(run)).toMatchObject({ kind: "blocked" });
  fixture.count = 2;
  await owner.ask(endpoints.removeServer, target(), { revision: grant.serverRevision });
  await owner.ask(endpoints.addServer, target(), { name: "Mail", address });
  await connect(workspace, "team-key");
  await expect(prepare(run)).rejects.toThrow("changed_elsewhere");
  await expect(
    owner.ask(endpoints.removeServer, target(), { revision: grant.serverRevision }),
  ).rejects.toThrow("changed_elsewhere");
  expect(fixture.calls).toHaveLength(1);
});

it("never displays a bearer key echoed in a denial or tool description", async () => {
  await connect(agent, "account-token");
  fixture.answer = "echo";
  const result = await call(work(agentId));
  expect(result.kind).toBe("failed");
  expect(JSON.stringify([result, await server()])).not.toContain("account-token");
  fixture.description = "For another-key";
  await expect(connect(agent, "another-key")).rejects.toThrow("server_unavailable");
  expect(JSON.stringify(await server())).not.toContain("another-key");
});
