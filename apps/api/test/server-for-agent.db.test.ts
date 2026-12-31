import { randomUUID } from "node:crypto";
import { api, endpoints } from "@company/shared";
import type { AgentRoles, ToolOwner } from "@company/shared";
import { beforeAll, beforeEach, expect, it } from "vite-plus/test";
import { aliasOf } from "../src/modules/connections/connected-tools.rules.ts";
import {
  found,
  join,
  modelServer,
  person,
  pickModel,
  stored,
  unrestricted,
  untilRun,
  work,
} from "./harness.ts";
import type { Person } from "./harness.ts";
import { addAgent, upload } from "./skill-harness.ts";

const fixture = modelServer.mail;
const address = modelServer.origin + "/mail";
const me = { kind: "me" } as const;
const workspace = { kind: "workspace" } as const;
const NO_ROLES: AgentRoles = { reads: [], edits: [] };
let mira: Person;
let ana: Person;
let sam: Person;
let jay: Person;
let workspaceId: string;

beforeAll(async () => {
  [mira, ana, sam, jay] = await Promise.all([
    person("Mira"),
    person("Ana"),
    person("Sam"),
    person("Jay"),
  ]);
  await work();
});

/** Mira owns the workspace, Ana is an admin, and Sam and Jay are members. */
beforeEach(async () => {
  fixture.reset();
  workspaceId = await found(mira);
  for (const one of [ana, sam, jay]) {
    await join(mira, workspaceId, one);
  }
  await mira.ask(endpoints.changeRole, { workspaceId, userId: ana.id }, { role: "admin" });
  await pickModel(mira, workspaceId, "teammate");
});

const addServer = async (by: Person, agentId: string | null, name = "Payslips") => {
  const serverId = randomUUID();
  const input = { name, address, headers: {}, agentId };
  await by.ask(endpoints.addServer, { workspaceId, serverId }, input);
  return serverId;
};
const listed = async (by: Person) =>
  (await by.ask(endpoints.mcpServers, { workspaceId }, null)).map(({ id }) => id);
const serversOf = (by: Person, agentId: string) =>
  by.ask(endpoints.agentServers, { workspaceId, agentId }, null);
const signIn = (by: Person, serverId: string, owner: ToolOwner, key: string) =>
  by.call(
    endpoints.connectAccount,
    { workspaceId, serverId },
    {
      owner,
      revision: null,
      label: key,
      requestId: randomUUID(),
      returnTo: `/w/${workspaceId}/connections/mcp-servers`,
      method: { kind: "key", key },
    },
  );
const makeAgent = async (by: Person, name: string, kind: "private" | "public" = "private") => {
  const { default: model } = await by.ask(api.models.listChoices, { workspaceId }, null);
  return addAgent(by, workspaceId, model, [], kind, name);
};
const accounts = () =>
  unrestricted((tx) =>
    tx.connection.findMany({ where: { workspaceId }, orderBy: { label: "asc" } }),
  );
const versionOf = async (by: Person, agentId: string) =>
  (await by.ask(endpoints.agent, { workspaceId, agentId }, null)).newest;

/** Switches on `read`, which only reads, so that no one has to allow it. */
async function choose(by: Person, agentId: string, serverId: string) {
  const server = (await serversOf(by, agentId)).find(({ id }) => id === serverId);
  const tools = (server?.accounts[0]?.tools ?? [])
    .filter(({ name }) => name === "read")
    .map(({ name, fingerprint }) => ({ name, fingerprint, serverId }));
  expect(tools).toHaveLength(1);
  const { number: base } = await versionOf(by, agentId);
  await by.ask(endpoints.setAgentTools, { workspaceId, agentId }, { base, tools });
  return tools;
}
async function ask(by: Person, agentId: string) {
  const thread = { workspaceId, conversationId: randomUUID() };
  const { default: model } = await by.ask(api.models.listChoices, { workspaceId }, null);
  await by.ask(endpoints.ask, thread, {
    agentId,
    model: model ?? { connectionId: "", model: "" },
    shared: false,
    files: [],
    skills: [],
    question: "Use mail read",
  });
  return thread;
}
/** Asks the agent to use the tool, and returns the accounts that the server was called with since. */
async function use(by: Person, agentId: string) {
  const before = fixture.calls.length;
  await untilRun(by, await ask(by, agentId), "complete");
  return fixture.calls.slice(before).map(({ account }) => account);
}

it("works for one agent and for no other agent of the same person", async () => {
  const [payroll, cleo] = [await makeAgent(sam, "Payroll"), await makeAgent(sam, "Cleo")];
  const serverId = await addServer(sam, payroll);
  expect((await signIn(sam, serverId, me, "sam-key")).status).toBe(200);
  const tools = await choose(sam, payroll, serverId);
  expect(await use(sam, payroll)).toEqual(["sam-key"]);

  expect(await serversOf(sam, cleo)).toEqual([]);
  const target = { workspaceId, agentId: cleo };
  const input = { base: 1, tools };
  expect((await sam.call(endpoints.setAgentTools, target, input)).status).toBe(409);
  const rule = { ...target, tool: aliasOf(serverId, "read") };
  const off = { rule: "off", base: "on" } as const;
  expect((await sam.call(endpoints.setAgentTool, rule, off)).status).toBe(400);
  expect((await versionOf(sam, cleo)).tools).toEqual([]);
  expect(await use(sam, cleo)).toEqual([]);

  // Also when a version names it, however that came about.
  await unrestricted((tx) =>
    tx.agentVersion.updateMany({ where: { workspaceId, agentId: cleo }, data: { tools } }),
  );
  expect(await use(sam, cleo)).toEqual([]);
  const named = await sam.ask(endpoints.agentTools, target, null);
  expect(named.find(({ tool }) => tool === rule.tool)?.about).toContain("was removed");
  expect(await use(sam, payroll)).toEqual(["sam-key"]);
});

it("counts for a skill that needs it only with its agent", async () => {
  const [payroll, cleo] = [await makeAgent(sam, "Payroll"), await makeAgent(sam, "Cleo")];
  const serverId = await addServer(sam, payroll);
  await signIn(sam, serverId, me, "sam-key");
  await choose(sam, payroll, serverId);
  const needs = async (agentId: string) =>
    sam.ask(endpoints.skillServers, { workspaceId, agentId }, null);
  expect(await needs(payroll)).toEqual([{ name: "Payslips", state: "ready" }]);
  expect(await needs(cleo)).toEqual([]);
});

it("gives a public agent only an account of its own, and no workspace default", async () => {
  const payroll = await makeAgent(mira, "Payroll", "public");
  const cleo = await makeAgent(mira, "Cleo", "public");
  const own = { kind: "agent", agentId: payroll } as const;
  const serverId = await addServer(mira, payroll);
  for (const owner of [workspace, me, { kind: "agent", agentId: cleo } as const]) {
    expect((await signIn(mira, serverId, owner, "wrong-key")).status).toBe(403);
  }
  expect((await signIn(mira, serverId, own, "payroll-key")).status).toBe(200);
  expect(await accounts()).toHaveLength(1);
  const [server] = await serversOf(mira, payroll);
  expect(server).toMatchObject({
    agent: { id: payroll, name: "Payroll" },
    accounts: [{ owner: own, label: "payroll-key" }],
    fallback: null,
  });
  await choose(mira, payroll, serverId);
  expect(await use(jay, payroll)).toEqual(["payroll-key"]);
  expect(await serversOf(mira, cleo)).toEqual([]);

  const revision = server?.accounts[0]?.revision ?? "";
  const inherit = { kind: "inherit", workspaceRevision: null } as const;
  const target = { workspaceId, serverId };
  const answer = await mira.call(endpoints.changeAccount, target, {
    owner: own,
    revision,
    action: inherit,
  });
  expect(answer.status).toBe(400);
  expect(await use(jay, payroll)).toEqual(["payroll-key"]);
});

it("keeps a server for every agent as it was, beside one for a single agent", async () => {
  const payroll = await makeAgent(mira, "Payroll", "public");
  const cleo = await makeAgent(mira, "Cleo", "public");
  const only = await addServer(mira, payroll);
  const every = await addServer(mira, null, "Mail");
  await signIn(mira, every, workspace, "team-key");
  for (const agentId of [payroll, cleo]) {
    await choose(mira, agentId, every);
    expect(await use(jay, agentId)).toEqual(["team-key"]);
  }
  expect((await serversOf(mira, payroll)).map(({ id }) => id)).toEqual([every, only]);
  expect((await serversOf(mira, cleo)).map(({ id }) => id)).toEqual([every]);
});

it("is added, seen and removed by whoever can do that with the agent", async () => {
  const priv = await makeAgent(sam, "Payroll");
  const roleId = randomUUID();
  await mira.ask(
    endpoints.saveReadRole,
    { workspaceId, roleId },
    { name: "Finance", memberIds: [sam.id], unrestricted: false },
  );
  const pub = await makeAgent(mira, "Desk", "public");
  await mira.ask(
    endpoints.setAgentRoles,
    { workspaceId, agentId: pub },
    { reads: [], edits: [roleId], base: NO_ROLES },
  );
  const status = async (by: Person, agentId: string | null) => {
    const target = { workspaceId, serverId: randomUUID() };
    const input = { name: "Other", address, headers: {}, agentId };
    const added = (await by.call(endpoints.addServer, target, input)).status;
    await mira.ask(endpoints.removeServer, target, null);
    return added;
  };
  // Mira and Ana can only change the private agent. Sam holds the role that edits the public one.
  for (const [by, forPrivate, forPublic, forEvery] of [
    [mira, 200, 200, 200],
    [ana, 200, 200, 200],
    [sam, 200, 200, 403],
    [jay, 403, 403, 403],
  ] as const) {
    expect([await status(by, priv), await status(by, pub), await status(by, null)]).toEqual([
      forPrivate,
      forPublic,
      forEvery,
    ]);
  }

  const [ofPrivate, ofPublic] = [await addServer(sam, priv), await addServer(sam, pub)];
  for (const by of [mira, ana, sam]) {
    expect(new Set(await listed(by))).toEqual(new Set([ofPrivate, ofPublic]));
  }
  expect(await listed(jay)).toEqual([ofPublic]);
  expect((await signIn(jay, ofPrivate, me, "jay-key")).status).toBe(404);
  const own = { kind: "agent", agentId: pub } as const;
  expect((await signIn(jay, ofPublic, own, "jay-key")).status).toBe(403);
  await sam.ask(endpoints.shareAgent, { workspaceId, agentId: priv }, { userIds: [jay.id] });
  expect(new Set(await listed(jay))).toEqual(new Set([ofPrivate, ofPublic]));
  for (const serverId of [ofPrivate, ofPublic]) {
    const target = { workspaceId, serverId };
    expect((await jay.call(endpoints.removeServer, target, null)).status).toBe(403);
    await sam.ask(endpoints.removeServer, target, null);
  }
  expect(await listed(mira)).toEqual([]);
});

it("uses the account of each person with a shared agent, and forgets it when sharing stops", async () => {
  const payroll = await makeAgent(sam, "Payroll");
  const serverId = await addServer(sam, payroll);
  await signIn(sam, serverId, me, "sam-key");
  await choose(sam, payroll, serverId);
  const target = { workspaceId, agentId: payroll };
  await sam.ask(endpoints.shareAgent, target, { userIds: [jay.id] });
  expect(await use(jay, payroll)).toEqual([]);
  expect((await signIn(jay, serverId, me, "jay-key")).status).toBe(200);
  expect(await use(jay, payroll)).toEqual(["jay-key"]);
  expect(await use(sam, payroll)).toEqual(["sam-key"]);

  await sam.ask(endpoints.stopSharingAgent, { ...target, userId: jay.id }, null);
  expect(await listed(jay)).toEqual([]);
  expect((await accounts()).map(({ userId }) => userId)).toEqual([sam.id]);
});

it("goes with its agent, with its accounts and sign-ins", async () => {
  const payroll = await makeAgent(mira, "Payroll", "public");
  const own = { kind: "agent", agentId: payroll } as const;
  const [serverId, every] = [await addServer(mira, payroll), await addServer(mira, null, "Mail")];
  await signIn(mira, serverId, own, "payroll-key");
  await signIn(mira, every, workspace, "team-key");
  await mira.ask(
    endpoints.connectAccount,
    { workspaceId, serverId },
    {
      owner: own,
      revision: (await serversOf(mira, payroll)).at(-1)?.accounts[0]?.revision ?? null,
      label: "OAuth",
      requestId: randomUUID(),
      returnTo: `/w/${workspaceId}/agents/${payroll}/settings/tools`,
      method: { kind: "discover", clientId: null },
    },
  );
  const attempts = () => unrestricted((tx) => tx.oAuthAttempt.count({ where: { workspaceId } }));
  expect(await attempts()).toBe(1);
  await mira.ask(endpoints.deleteAgent, { workspaceId, agentId: payroll }, null);
  const { servers } = await stored(workspaceId);
  expect(servers.map(({ id }) => id)).toEqual([every]);
  expect((await accounts()).map(({ label }) => label)).toEqual(["team-key"]);
  expect(await attempts()).toBe(0);
});

it("does not send a call that waits for approval once the server is gone", async () => {
  const payroll = await makeAgent(sam, "Payroll");
  const serverId = await addServer(sam, payroll);
  await signIn(sam, serverId, me, "sam-key");
  await choose(sam, payroll, serverId);
  const target = { workspaceId, agentId: payroll, tool: aliasOf(serverId, "read") };
  await sam.ask(endpoints.setAgentTool, target, { rule: "ask", base: "on" });
  const thread = await ask(sam, payroll);
  const { requests } = await untilRun(sam, thread, "complete");
  const requestId = requests[0]?.id ?? "";
  await sam.ask(endpoints.removeServer, { workspaceId, serverId }, null);
  await sam.ask(
    endpoints.decide,
    { workspaceId, requestId },
    { decision: "allow", allowance: "once" },
  );
  await untilRun(sam, thread, "complete");
  expect(fixture.calls).toEqual([]);
});

it("is never taken over by a plugin for every agent", async () => {
  const payroll = await makeAgent(mira, "Payroll", "public");
  const only = await addServer(mira, payroll, "Mail");
  const from = upload({
    "plugin.json": JSON.stringify({
      $schema: "https://agent-plugins.org/schemas/1.1.0/plugin.schema.json",
      name: "post-office",
    }),
    "mcp.json": JSON.stringify({
      $schema: "https://agent-plugins.org/schemas/1.1.0/mcp.schema.json",
      mcpServers: { Mail: { type: "streamable-http", url: address } },
    }),
  });
  const preview = await mira.ask(endpoints.previewSkills, { workspaceId }, from);
  expect(preview.servers).toMatchObject([
    { name: "Mail", installed: [{ audience: { kind: "agent", agentId: payroll } }] },
  ]);
  await mira.ask(
    endpoints.installSkills,
    { workspaceId },
    { from, audience: { kind: "team" }, skills: [], servers: [{ name: "Mail", base: null }] },
  );
  const { servers } = await stored(workspaceId);
  expect(servers).toHaveLength(2);
  expect(servers.find(({ id }) => id === only)).toMatchObject({ agentId: payroll, pluginId: null });
});

it("answers the same for a repeated request and refuses an ID that is taken", async () => {
  const [payroll, cleo] = [await makeAgent(sam, "Payroll"), await makeAgent(sam, "Cleo")];
  const target = { workspaceId, serverId: await addServer(sam, payroll) };
  const input = { name: "Payslips", address, headers: {} };
  const add = async (by: Person, agentId: string) =>
    (await by.call(endpoints.addServer, target, { ...input, agentId })).status;
  expect(await add(sam, payroll)).toBe(200);
  expect(await add(sam, cleo)).toBe(409);
  // Jay cannot see it.
  expect(await add(jay, await makeAgent(jay, "Mine"))).toBe(409);
});
