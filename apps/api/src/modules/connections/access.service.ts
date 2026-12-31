import { toolSummary } from "@company/shared";
import type { ChosenTools, ToolAccount, ToolOwner, McpServer } from "@company/shared";
import { z } from "zod";
import type { Runtime } from "../../app/runtime.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { Problem } from "../../platform/problem.ts";
import { openKey } from "../../platform/sealed-key.ts";
import type { ServerAccess } from "../skills/loaded-skill.text.ts";
import { requiredServers } from "../skills/markdown.rules.ts";
import type { Grant, Server } from "./connections.repository.ts";
import { catalog } from "./connections.schemas.ts";
import type { WithAccounts } from "./connections.service.ts";
import { credentials } from "./oauth.client.ts";

/** An agent as far as its servers and accounts go. */
interface Working {
  id: string;
  kind: "private" | "public";
}
/** A public agent has accounts of its own, and a private one uses those of its person. */
export const ownerIn = ({ id, kind }: Working): ToolOwner =>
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

export function view(runtime: Runtime, server: WithAccounts, owner?: ToolOwner): McpServer {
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
