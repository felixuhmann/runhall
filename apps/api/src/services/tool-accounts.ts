import { randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import { chosenTools } from "@company/shared";
import type { AccountAction, ChosenTools, ToolOwner } from "@company/shared";
import { sealKey } from "../domain/sealed-key.ts";
import type { Grant } from "../repositories/connection-records.ts";
import type { Reader } from "../repositories/database.ts";
import type { WorkspaceRecords } from "../repositories/workspace-records.ts";
import { accountOf, checked, openGrant, place } from "./connections.ts";
import type { Target, WithAccounts } from "./connections.ts";
import { enter, enterAs } from "./gate.ts";
import { Problem } from "./problem.ts";
import type { Runtime } from "./runtime.ts";
import { catalog, discoverTools, isRefused, sendTool } from "./tool-gateway.ts";
import type { Outcome, ToolInput } from "./tool-gateway.ts";
import { issue } from "./tool-oauth.ts";

interface Access extends Target {
  reader: Reader;
  owner: ToolOwner;
}

export function resolveConnection(server: WithAccounts, owner: ToolOwner) {
  const row = accountOf(server, owner);
  return owner.kind === "agent" && !row ? accountOf(server, { kind: "workspace" }) : row;
}

const disconnected = (scopes: Array<string>) => ({
  revision: randomUUID(),
  sealed: null,
  catalog: [],
  scopes,
  refreshing: null,
  startedAt: null,
});

async function current(records: WorkspaceRecords, target: Access, expected: Grant) {
  const server = await records.connections.server(target.serverId);
  const row = server && resolveConnection(server, target.owner);
  if (!server || !row || row.id !== expected.id || row.revision !== expected.revision) {
    throw new Problem("changed_elsewhere");
  }
  return { server, row };
}

function locked<T>(
  runtime: Runtime,
  target: Access,
  expected: Grant,
  work: (records: WorkspaceRecords, server: WithAccounts, row: Grant) => Promise<T>,
) {
  return enterAs(runtime.database, target.workspaceId, target.reader, async ({ records }) => {
    await records.lock();
    const { server, row } = await current(records, target, expected);
    return work(records, server, row);
  });
}

const CLAIM_MS = 20_000;

/** Commit the claim before spending a rotating token. Nobody retries a stranded claim. */
async function accessToken(runtime: Runtime, target: Access, expected: Grant, signal: AbortSignal) {
  const deadline = Date.now() + CLAIM_MS;
  for (;;) {
    signal.throwIfAborted();
    const result = await locked(runtime, target, expected, async (records, server, row) => {
      const grant = openGrant(runtime, server, row);
      if (!grant) {
        return { kind: "reconnect" } as const;
      }
      if (grant.expires === null || grant.expires > Date.now()) {
        return { kind: "ready", token: grant.token } as const;
      }
      if (row.startedAt && Date.now() - row.startedAt.getTime() < CLAIM_MS) {
        return { kind: "wait" } as const;
      }
      if (row.refreshing || !grant.refresh || !grant.registration) {
        await records.connections.update(row, disconnected(row.scopes));
        return { kind: "reconnect" } as const;
      }
      const refreshing = randomUUID();
      await records.connections.update(row, { refreshing, startedAt: new Date() });
      return {
        kind: "refresh",
        refreshing,
        provider: grant.registration,
        refresh: grant.refresh,
        requestId: grant.requestId,
      } as const;
    });
    if (result.kind === "ready") {
      return result.token;
    }
    if (result.kind === "reconnect") {
      throw new Problem("sign_in_failed");
    }
    if (result.kind === "wait") {
      if (Date.now() > deadline) {
        throw new Problem("server_unavailable");
      }
      await wait(100, undefined, { signal });
      continue;
    }
    const renewed = await issue(
      runtime,
      result.provider,
      { grant_type: "refresh_token", refresh_token: result.refresh },
      expected.scopes,
    ).catch(() => null);
    const usable = await locked(runtime, target, expected, async (records, server, row) => {
      if (row.refreshing !== result.refreshing) {
        throw new Problem("changed_elsewhere");
      }
      if (!renewed || row.scopes.some((scope) => !renewed.scopes.includes(scope))) {
        await records.connections.update(row, disconnected(row.scopes));
        return false;
      }
      const sealed = sealKey(
        runtime.encryptionSecret,
        place(server, row),
        JSON.stringify({ ...renewed.credentials, requestId: result.requestId }),
      );
      await records.connections.update(row, {
        sealed,
        refreshing: null,
        startedAt: null,
        scopes: renewed.scopes,
      });
      return true;
    });
    if (!usable || !renewed) {
      throw new Problem("sign_in_failed");
    }
    return renewed.credentials.token;
  }
}

async function refused(
  runtime: Runtime,
  target: Access,
  row: Grant,
  error: { scopes: Array<string> },
) {
  await locked(runtime, target, row, async (records, _server, latest) => {
    await records.connections.update(
      latest,
      disconnected([...new Set([...latest.scopes, ...error.scopes])]),
    );
  });
}

export async function changeAccount(
  runtime: Runtime,
  userId: string,
  target: Target,
  input: AccountAction,
  signal: AbortSignal,
) {
  const { workspaceId, serverId } = target;
  const { owner, action } = input;
  const initial = await enter(
    runtime.database,
    { workspaceId, userId, lock: true },
    async (entry) => {
      const { server, row } = await checked(entry, serverId, input);
      if (!row) {
        throw new Problem("not_found");
      }
      const { connections } = entry.records;
      if (action.kind === "inherit") {
        if (owner.kind !== "agent") {
          throw new Problem("invalid");
        }
        const agentServer = (await connections.forPublicAgent(owner.agentId)).find(
          (item) => item.id === serverId,
        );
        if (
          !agentServer ||
          (accountOf(agentServer, { kind: "workspace" })?.revision ?? null) !==
            action.workspaceRevision
        ) {
          throw new Problem("changed_elsewhere");
        }
        await connections.remove(row.id);
      } else if (action.kind === "revoke") {
        await connections.update(row, disconnected([]));
      } else {
        return { server, row };
      }
      return null;
    },
  );
  if (initial) {
    const { server, row } = initial;
    const access = { ...target, reader: { userId }, owner };
    const token = await accessToken(runtime, access, row, signal);
    try {
      const tools = await discoverTools(runtime, server.address, token, signal);
      await enter(runtime.database, { workspaceId, userId, lock: true }, async (entry) => {
        const { row: latest } = await checked(entry, serverId, input);
        if (!latest || latest.checkedAt.getTime() !== row.checkedAt.getTime()) {
          throw new Problem("changed_elsewhere");
        }
        await entry.records.connections.update(latest, { catalog: tools, checkedAt: new Date() });
      });
    } catch (error) {
      if (!isRefused(error)) {
        throw error;
      }
      await refused(runtime, access, row, error);
      throw new Problem("sign_in_failed");
    }
  }
  return null;
}

export interface AgentWork extends Target {
  reader: Reader;
  agentId: string;
  version: number;
}
function asAgent(work: AgentWork): Access {
  const { reader } = work;
  if ("agentId" in reader && reader.agentId !== work.agentId) {
    throw new Problem("forbidden");
  }
  return {
    ...work,
    owner: "agentId" in reader ? { kind: "agent", agentId: work.agentId } : { kind: "me" },
  };
}

export async function prepareCall(records: WorkspaceRecords, work: AgentWork, name: string) {
  const { agentId, version, serverId } = work;
  const agent = await records.agents.find(agentId);
  const saved = await records.agents.version(agentId, version);
  const publicReader = "agentId" in work.reader;
  if (!saved || !agent?.canUse || (agent.kind === "public") !== publicReader) {
    throw new Problem("forbidden");
  }
  const tools: ChosenTools = chosenTools.parse(saved.tools);
  const selected = tools.find((tool) => tool.serverId === serverId && tool.name === name);
  const server = await records.connections.server(serverId);
  if (!server || !selected || server.revision !== selected.serverRevision) {
    throw new Problem("changed_elsewhere");
  }
  const row = resolveConnection(server, asAgent(work).owner);
  const tool = row && catalog.parse(row.catalog).find((item) => item.name === name);
  if (!row || !row.sealed || !tool || tool.fingerprint !== selected.fingerprint) {
    return {
      kind: "blocked",
      text:
        server.name +
        " · " +
        (row?.label ?? "No account") +
        ". Reconnect or check the selected tools.",
    } as const;
  }
  return {
    kind: "ready",
    name,
    server: server.name,
    label: row.label,
    revision: row.revision,
    connectionId: row.id,
    fingerprint: tool.fingerprint,
    rule: tool.readOnly ? "on" : "ask",
  } as const;
}
type Prepared = Extract<Awaited<ReturnType<typeof prepareCall>>, { kind: "ready" }>;

/** The caller supplies its durable send decision. A lost reply never enters a retry path. */
export async function callTool(
  runtime: Runtime,
  work: AgentWork,
  proposal: Prepared,
  input: ToolInput,
  signal: AbortSignal,
  markSent: (records: WorkspaceRecords) => Promise<boolean>,
  progress?: (value: number) => void,
): Promise<Outcome> {
  const target = asAgent(work);
  const blocked: Outcome = {
    kind: "blocked",
    text:
      proposal.server +
      " · " +
      proposal.label +
      ". Check this account and tool before trying again.",
  };
  try {
    const { server, row } = await enterAs(
      runtime.database,
      work.workspaceId,
      work.reader,
      async ({ records }) => {
        await records.lockShared();
        const server = await records.connections.server(work.serverId);
        const row = server && resolveConnection(server, target.owner);
        if (
          !server ||
          !row ||
          row.id !== proposal.connectionId ||
          row.revision !== proposal.revision
        ) {
          throw new Problem("changed_elsewhere");
        }
        return { server, row };
      },
    );
    const token = await accessToken(runtime, target, row, signal);
    try {
      return await sendTool(runtime, server.address, token, signal, {
        name: proposal.name,
        fingerprint: proposal.fingerprint,
        input,
        ...(progress ? { progress } : null),
        beforeSend: () =>
          locked(runtime, target, row, async (records) => {
            const fresh = await prepareCall(records, work, proposal.name);
            if (
              fresh.kind !== "ready" ||
              fresh.fingerprint !== proposal.fingerprint ||
              signal.aborted
            ) {
              return false;
            }
            return markSent(records);
          }),
      });
    } catch (error) {
      if (isRefused(error)) {
        await refused(runtime, target, row, error);
        return {
          kind: "failed",
          text: proposal.server + " refused " + proposal.label + ". Reconnect this account.",
        };
      }
      return blocked;
    }
  } catch {
    return blocked;
  }
}
