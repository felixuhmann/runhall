import { randomUUID } from "node:crypto";
import { can } from "@company/shared";
import type { AccountTarget, ToolOwner } from "@company/shared";
import type { Runtime } from "../../app/runtime.ts";
import { enter } from "../../database/gate.ts";
import type { Entry } from "../../database/gate.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { Problem } from "../../platform/problem.ts";
import { openKey, sealKey } from "../../platform/sealed-key.ts";
import { agentServers, view, ownerIn, accountOf, openGrant } from "./access.service.ts";
import type { Grant, Server } from "./connections.repository.ts";
import { headerPlace } from "./mcp-session.client.ts";
import { safeAddress } from "./oauth.client.ts";

export interface Target {
  workspaceId: string;
  serverId: string;
}
type Installed = Server & {
  plugin: { id: string; name: string } | null;
  agent: { id: string; actor: { name: string | null; face: string | null } } | null;
};
export type WithAccounts = Installed & { connections: Array<Grant> };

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
  const brought = address === server.address ? "same" : "changed";
  const state = server.plugin ? brought : "manual";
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

async function checkMayUse({ records, role }: Entry, owner: ToolOwner) {
  if (owner.kind === "workspace" && !can(role, "servers.manage")) {
    throw new Problem("forbidden");
  }
  if (owner.kind === "agent") {
    const agent = await records.agents.find(owner.agentId);
    if (!agent?.canEdit || agent.kind !== "public") {
      throw new Problem("forbidden");
    }
  }
}

/** The server of one agent takes its own account when it is public, and that of the person when it is private. */
async function checkTakes({ records }: Entry, agentId: string, owner: ToolOwner) {
  const agent = await records.agents.find(agentId);
  const only = agent && ownerIn(agent);
  if (only?.kind !== owner.kind || (owner.kind === "agent" && owner.agentId !== agent?.id)) {
    throw new Problem("forbidden");
  }
}

export async function checked(
  entry: Entry,
  serverId: string,
  { owner, revision }: AccountTarget,
  request?: { runtime: Runtime; requestId: string },
) {
  await checkMayUse(entry, owner);
  const server = await entry.records.connections.server(serverId);
  if (!server) {
    throw new Problem("not_found");
  }
  if (server.agentId) {
    await checkTakes(entry, server.agentId, owner);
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
