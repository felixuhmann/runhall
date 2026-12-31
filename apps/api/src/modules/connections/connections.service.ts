import { randomUUID } from "node:crypto";
import { can, uuid, toolSummary, toolSignInInput } from "@company/shared";
import type {
  AccountTarget,
  ChosenTools,
  SignInInput,
  SignInResult,
  ToolAccount,
  ToolOwner,
  McpServer,
} from "@company/shared";
import { z } from "zod";
import type { Runtime } from "../../app/runtime.ts";
import { enter } from "../../database/gate.ts";
import type { Entry } from "../../database/gate.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { Problem } from "../../platform/problem.ts";
import { openKey, sealKey } from "../../platform/sealed-key.ts";
import type { ServerAccess } from "../skills/loaded-skill.text.ts";
import { requiredServers } from "../skills/markdown.rules.ts";
import type { Grant, Server } from "./connections.repository.ts";
import { catalog, headerPlace, isRefused, listCatalog } from "./mcp.client.ts";
import {
  authorize,
  callbackPath,
  credentials,
  digest,
  exchange,
  issue,
  safeAddress,
} from "./oauth.client.ts";
import type { Credentials } from "./oauth.client.ts";

export interface Target {
  workspaceId: string;
  serverId: string;
}
type Installed = Server & {
  plugin: { id: string; name: string } | null;
  agent: { id: string; actor: { name: string | null; face: string | null } } | null;
};
export type WithAccounts = Installed & { connections: Array<Grant> };

/** An agent as far as its servers and accounts go. */
interface Working {
  id: string;
  kind: "private" | "public";
}
/** A public agent has accounts of its own, and a private one uses those of its person. */
const ownerIn = ({ id, kind }: Working): ToolOwner =>
  kind === "public" ? { kind: "agent", agentId: id } : { kind: "me" };

const ownerOf = (row: Grant): ToolOwner =>
  row.agentId
    ? { kind: "agent", agentId: row.agentId }
    : row.userId
      ? { kind: "me" }
      : { kind: "workspace" };
export function accountOf(server: WithAccounts, owner: ToolOwner) {
  return server.connections.find((row) =>
    owner.kind === "agent" ? row.agentId === owner.agentId : ownerOf(row).kind === owner.kind,
  );
}

type Place = Pick<Grant, "id" | "userId" | "agentId" | "revision">;
export const place = (server: Server, row: Place) => ({
  workspaceId: server.workspaceId,
  connectionId: row.id,
  address: JSON.stringify([
    "mcp",
    server.id,
    server.headers,
    server.address,
    row.agentId,
    row.userId,
    row.revision,
  ]),
});
const stored = credentials.extend({ requestId: z.uuid() });
export function openGrant(runtime: Runtime, server: Server, row: Grant) {
  const value = row.sealed && openKey(runtime.encryptionSecret, place(server, row), row.sealed);
  return value ? stored.parse(JSON.parse(value)) : null;
}

export function resolveConnection(server: WithAccounts, owner: ToolOwner) {
  return (
    accountOf(server, owner) ??
    (owner.kind === "agent" ? accountOf(server, { kind: "workspace" }) : undefined)
  );
}

function view(runtime: Runtime, server: WithAccounts, owner?: ToolOwner): McpServer {
  const { id, address, name } = server;
  const chosen = owner && resolveConnection(server, owner);
  const fallback = chosen?.agentId && accountOf(server, { kind: "workspace" });
  const summary = (row: Grant) => ({
    revision: row.revision,
    label: row.label,
    status: openGrant(runtime, server, row) ? ("ready" as const) : ("reconnect" as const),
  });
  const accounts = owner ? (chosen ? [chosen] : []) : server.connections;
  return {
    id,
    address,
    name,
    plugin: server.plugin,
    agent: server.agent && {
      id: server.agent.id,
      name: server.agent.actor.name ?? "",
      face: server.agent.actor.face ?? "",
    },
    fallback: fallback ? summary(fallback) : null,
    accounts: accounts.map((row): ToolAccount => {
      const known = catalog.parse(row.catalog);
      return {
        ...summary(row),
        owner: ownerOf(row),
        checkedAt: row.checkedAt.toISOString(),
        tools: z.array(toolSummary).parse(known.tools),
        skills: known.skills.map(({ frontmatter }) => ({
          name: frontmatter.name,
          description: frontmatter.description,
          requires: requiredServers(frontmatter),
        })),
        skillProblem: known.skillProblem,
      };
    }),
  };
}

/** The servers one agent works with and the accounts it would use, after a check of access. */
function serversFor(
  records: WorkspaceRecords,
  agent: Working,
  owner: ToolOwner,
  ids?: Array<string>,
) {
  const list = () => records.connections.servers({ agentId: agent.id, ...(ids && { ids }) });
  return owner.kind === "agent" ? records.actingAs(owner, list) : list();
}

/** Settings, the start of a run and the last check before sending use the same binding. */
export async function chosenWith(
  records: WorkspaceRecords,
  agent: Working,
  chosen: ChosenTools,
  includeUnselected = false,
) {
  const owner = ownerIn(agent);
  const ids = [...new Set(chosen.map((tool) => tool.serverId))];
  const servers = await serversFor(records, agent, owner, includeUnselected ? undefined : ids);
  const known = new Map(
    servers.map((server) => {
      const row = resolveConnection(server, owner);
      const available = row?.sealed && ids.includes(server.id) ? catalog.parse(row.catalog) : null;
      return [
        server.id,
        {
          server: server.name,
          row,
          entries: available?.skills ?? [],
          tools: new Map(available?.tools.map((item) => [item.name, item])),
        },
      ];
    }),
  );
  const bindings = chosen.map((choice) => {
    const found = known.get(choice.serverId);
    if (!found) {
      return { choice, server: null, reason: "A selected MCP server was removed." };
    }
    const { server, row, tools, entries } = found;
    const label = server + " · " + (row?.label ?? "No account");
    if (!row?.sealed) {
      return { choice, server, reason: label + ". Connect this account to use its tools." };
    }
    const item = tools.get(choice.name);
    if (item?.fingerprint !== choice.fingerprint) {
      return {
        choice,
        server,
        reason:
          label + ". A selected tool changed or is no longer available. Check the agent’s tools.",
      };
    }
    return { choice, server, row, item, entries, reason: null };
  });
  const accounts = [...known.values()].map(({ server, row }) => ({
    name: server,
    connected: !!row?.sealed,
  }));
  return { bindings, accounts };
}

export function serverAccess(
  accounts: Array<{ name: string; connected: boolean }>,
  active: Array<string>,
) {
  const access: ServerAccess = new Map();
  for (const { name, connected } of accounts) {
    if (connected) {
      access.set(name, active.includes(name) ? "ready" : "choose");
    } else if (!access.has(name)) {
      access.set(name, "connect");
    }
  }
  return access;
}

export async function agentServers(runtime: Runtime, records: WorkspaceRecords, agentId: string) {
  const agent = await records.agents.find(agentId);
  if (!agent) {
    throw new Problem("not_found");
  }
  if (!agent.canEdit) {
    throw new Problem("forbidden");
  }
  const owner = ownerIn(agent);
  const servers = await serversFor(records, agent, owner);
  return servers.map((server) => view(runtime, server, owner));
}

export function listServers(
  runtime: Runtime,
  userId: string,
  workspaceId: string,
  agentId?: string,
) {
  return enter(runtime.database, { workspaceId, userId, lock: "shared" }, async ({ records }) => {
    if (agentId) {
      return agentServers(runtime, records, agentId);
    }
    return (await records.connections.servers()).map((server) => view(runtime, server));
  });
}

/** Owners and admins manage what every agent has, and whoever can edit an agent what only it has. */
export async function checkManages({ records, role }: Entry, agentId: string | null) {
  const allowed =
    agentId === null
      ? can(role, "servers.manage")
      : (await records.agents.find(agentId))?.canEdit === true;
  if (!allowed) {
    throw new Problem("forbidden");
  }
}

export async function addServer(
  runtime: Runtime,
  userId: string,
  { workspaceId, serverId }: Target,
  input: {
    name: string;
    address: string;
    headers: Record<string, string>;
    agentId: string | null;
  },
) {
  const request = { workspaceId, userId };
  await enter(runtime.database, { ...request, lock: "shared" }, (entry) =>
    checkManages(entry, input.agentId),
  );
  const address = (
    await safeAddress(runtime, input.address).catch(() => {
      throw new Problem("server_unavailable");
    })
  ).href;
  return enter(runtime.database, { ...request, lock: true }, async (entry) => {
    await checkManages(entry, input.agentId);
    return saveServer(
      runtime,
      entry.records,
      { workspaceId, serverId },
      { ...input, address, pluginId: null },
    );
  });
}

/** The workspace lock serializes installation with adding or removing a server. */
async function saveServer(
  runtime: Runtime,
  records: WorkspaceRecords,
  { workspaceId, serverId }: Target,
  input: Omit<Server, "workspaceId" | "id" | "headers"> & { headers: Record<string, string> },
) {
  const server = await records.connections.server(serverId);
  const data = {
    workspaceId,
    id: serverId,
    name: input.name,
    address: input.address,
    pluginId: input.pluginId,
    agentId: input.agentId,
  };
  const headers = JSON.stringify(input.headers);
  if (!server) {
    const isNew = await records.connections.addServer({
      ...data,
      headers: sealKey(runtime.encryptionSecret, headerPlace(data), headers),
    });
    if (!isNew) {
      throw new Problem("already_created");
    }
  } else if (
    server.name !== input.name ||
    server.address !== input.address ||
    server.pluginId !== input.pluginId ||
    server.agentId !== input.agentId ||
    openKey(runtime.encryptionSecret, headerPlace(server), server.headers) !== headers
  ) {
    throw new Problem("already_created");
  }
  return null;
}
/**
 * What a server of a plugin is already, among those of one agent or among those for every agent. The
 * manifest key is the server name. A manual entry needs explicit confirmation before adoption.
 */
export function installedServer(
  servers: Array<Installed>,
  { name: plugin, agentId }: Pick<Brought, "name" | "agentId">,
  { name, address }: { name: string; address: string },
) {
  const own = servers.filter((it) => it.agentId === agentId && it.name === name);
  const server =
    own.find((it) => it.plugin?.name === plugin) ?? own.find((it) => it.plugin === null);
  if (!server) {
    return null;
  }
  const state = !server.plugin ? "manual" : address === server.address ? "same" : "changed";
  return { id: server.id, address: server.address, state } as const;
}
/** The plugin that a server comes with, and the agent of both. */
interface Brought {
  id: string;
  name: string;
  agentId: string | null;
}

/** The workspace lock covers all selected components. A new host must never inherit any sign-ins. */
export async function installServer(
  runtime: Runtime,
  records: WorkspaceRecords,
  workspaceId: string,
  current: Array<Installed>,
  plugin: Brought,
  input: { name: string; address: string; base: { id: string; address: string } | null },
) {
  const { name, address, base } = input;
  const previous = installedServer(current, plugin, { name, address });
  if (previous?.state === "same") {
    return;
  }
  if (previous?.id !== base?.id || previous?.address !== base?.address) {
    throw new Problem("changed_elsewhere");
  }
  if (previous?.address === address) {
    await records.connections.setPlugin(previous.id, plugin.id);
    return;
  }
  if (previous) {
    // Cascades to all accounts and pending sign-ins, including a different person's private rows.
    await records.connections.removeServer(previous.id);
  }
  await saveServer(
    runtime,
    records,
    { workspaceId, serverId: previous?.id ?? randomUUID() },
    { name, address, pluginId: plugin.id, agentId: plugin.agentId, headers: {} },
  );
}

export function removeServer(runtime: Runtime, userId: string, { workspaceId, serverId }: Target) {
  return enter(runtime.database, { workspaceId, userId, lock: true }, async (entry) => {
    const { connections, plugins } = entry.records;
    const server = await connections.server(serverId);
    if (server) {
      await checkManages(entry, server.agentId);
      await connections.removeServer(serverId);
      await plugins.removeEmpty();
    }
    return null;
  });
}

export async function checked(
  { records, role }: Entry,
  serverId: string,
  { owner, revision }: AccountTarget,
  request?: { runtime: Runtime; requestId: string },
) {
  if (owner.kind === "workspace" && !can(role, "servers.manage")) {
    throw new Problem("forbidden");
  }
  if (owner.kind === "agent") {
    const agent = await records.agents.find(owner.agentId);
    if (!agent?.canEdit || agent.kind !== "public") {
      throw new Problem("forbidden");
    }
  }
  const server = await records.connections.server(serverId);
  if (!server) {
    throw new Problem("not_found");
  }
  if (server.agentId) {
    // Its own account when it is public, and that of the person when it is private.
    const agent = await records.agents.find(server.agentId);
    const only = agent && ownerIn(agent);
    if (only?.kind !== owner.kind || (owner.kind === "agent" && owner.agentId !== agent?.id)) {
      throw new Problem("forbidden");
    }
  }
  const row = accountOf(server, owner);
  const repeated = !!(
    row &&
    request &&
    openGrant(request.runtime, server, row)?.requestId === request.requestId
  );
  if (!repeated && (row?.revision ?? null) !== revision) {
    throw new Problem("changed_elsewhere");
  }
  return { server, row, repeated };
}

const attempt = toolSignInInput.omit({ method: true }).extend({ exchange });
type Details = Omit<SignInInput, "method">;
const attemptPlace = (workspaceId: string, id: string) => ({
  workspaceId,
  connectionId: id,
  address: "tool-oauth",
});
const checkRequest = (runtime: Runtime, userId: string, target: Target, input: Details) =>
  enter(runtime.database, { workspaceId: target.workspaceId, userId, lock: "shared" }, (entry) =>
    checked(entry, target.serverId, input, { runtime, requestId: input.requestId }),
  );

async function publish(
  runtime: Runtime,
  userId: string,
  target: Target,
  input: Details,
  server: Server,
  grant: Credentials,
  scopes: Array<string>,
  signal: AbortSignal,
) {
  const tools = await listCatalog(runtime, server, grant.token, signal);
  const { workspaceId, serverId } = target;
  return enter(runtime.database, { workspaceId, userId, lock: true }, async (entry) => {
    const {
      row,
      repeated,
      server: current,
    } = await checked(entry, serverId, input, {
      runtime,
      requestId: input.requestId,
    });
    if (current.headers !== server.headers) {
      throw new Problem("changed_elsewhere");
    }
    if (repeated) {
      return;
    }
    const { owner, label, requestId } = input;
    const data = {
      workspaceId,
      serverId,
      id: row?.id ?? randomUUID(),
      revision: randomUUID(),
      userId: owner.kind === "me" ? userId : null,
      agentId: owner.kind === "agent" ? owner.agentId : null,
    };
    const sealed = sealKey(
      runtime.encryptionSecret,
      place(server, data),
      JSON.stringify({ ...grant, requestId }),
    );
    await entry.records.connections.save({
      ...data,
      label,
      sealed,
      scopes,
      catalog: tools,
      checkedAt: new Date(),
    });
  });
}

export async function beginSignIn(
  runtime: Runtime,
  userId: string,
  sessionId: string,
  target: Target,
  input: SignInInput,
  signal: AbortSignal,
): Promise<SignInResult> {
  const { returnTo } = input;
  const path = URL.parse(returnTo, runtime.baseUrl);
  if (
    !returnTo.startsWith("/w/" + target.workspaceId + "/") ||
    !path ||
    path.pathname + path.search !== returnTo ||
    /%2f|%5c/iu.test(path.pathname)
  ) {
    throw new Problem("invalid");
  }
  const { server, row, repeated } = await checkRequest(runtime, userId, target, input);
  if (repeated) {
    return { kind: "connected" };
  }
  const { workspaceId, serverId } = target;
  const { method, ...details } = input;
  let challenge: string;
  try {
    await publish(
      runtime,
      userId,
      target,
      details,
      server,
      {
        token: method.kind === "key" ? method.key : null,
        refresh: null,
        expires: null,
        registration: null,
      },
      [],
      signal,
    );
    return { kind: "connected" };
  } catch (error) {
    if (!isRefused(error)) {
      throw error;
    }
    if (method.kind === "key") {
      throw new Problem("sign_in_failed");
    }
    challenge = error.challenge;
  }
  const signIn = await authorize(
    runtime,
    server.address,
    workspaceId,
    method.clientId,
    row?.scopes ?? [],
    challenge,
  ).catch(() => {
    throw new Problem("sign_in_failed");
  });
  if (signIn.kind !== "authorize") {
    return signIn;
  }
  const id = digest(sessionId + ":" + signIn.state);
  const sealed = sealKey(
    runtime.encryptionSecret,
    attemptPlace(workspaceId, id),
    JSON.stringify({ ...details, exchange: signIn.exchange }),
  );
  await enter(runtime.database, { workspaceId, userId, lock: true }, async (entry) => {
    if ((await checked(entry, serverId, input)).server.headers !== server.headers) {
      throw new Problem("changed_elsewhere");
    }
    await entry.records.connections.remember({
      workspaceId,
      serverId,
      userId,
      agentId: input.owner.kind === "agent" ? input.owner.agentId : null,
      digest: id,
      sealed,
      expiresAt: new Date(Date.now() + 600_000),
    });
  });
  return { kind: "authorize", url: signIn.url };
}

export async function finishSignIn(
  runtime: Runtime,
  userId: string,
  sessionId: string,
  query: URLSearchParams,
  signal: AbortSignal,
) {
  const state = query.get("state");
  const workspaceId = uuid.safeParse(state?.split(".")[0]).data;
  if (!workspaceId || !state) {
    return "/workspaces";
  }
  let path = new URL("/w/" + workspaceId + "/connections/mcp-servers", runtime.baseUrl);
  const back = (status: "connected" | "failed") => {
    path.searchParams.set("sign-in", status);
    return path.pathname + path.search;
  };
  try {
    const id = digest(sessionId + ":" + state);
    const saved = await enter(
      runtime.database,
      { workspaceId, userId, lock: true },
      ({ records }) => records.connections.consume(id),
    );
    if (!saved) {
      return back("failed");
    }
    const data = openKey(runtime.encryptionSecret, attemptPlace(workspaceId, id), saved.sealed);
    if (!data) {
      return back("failed");
    }
    const details = attempt.parse(JSON.parse(data));
    path = new URL(details.returnTo, runtime.baseUrl);
    const { registration, verifier, redirect, requireIssuer, scopes } = details.exchange;
    const code = query.get("code");
    if (
      [...query.keys()].some((key) => query.getAll(key).length !== 1) ||
      !code ||
      query.has("error") ||
      redirect !== runtime.baseUrl + callbackPath ||
      ((requireIssuer || query.has("iss")) && query.get("iss") !== registration.issuer)
    ) {
      return back("failed");
    }
    const target = { workspaceId, serverId: saved.serverId };
    const { server } = await checkRequest(runtime, userId, target, details);
    if (server.address !== registration.resource) {
      return back("failed");
    }
    const result = await issue(
      runtime,
      registration,
      { grant_type: "authorization_code", code, code_verifier: verifier, redirect_uri: redirect },
      scopes,
    );
    await publish(
      runtime,
      userId,
      target,
      details,
      server,
      result.credentials,
      result.scopes,
      signal,
    );
    return back("connected");
  } catch {
    return back("failed");
  }
}
