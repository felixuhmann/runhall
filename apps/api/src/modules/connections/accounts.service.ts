import { randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import { chosenTools } from "@company/shared";
import type { AccountAction, ChosenTools, ToolOwner } from "@company/shared";
import type { Runtime } from "../../app/runtime.ts";
import type { Reader } from "../../database/actors.ts";
import { enter, enterAs } from "../../database/gate.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { Problem, isProblem } from "../../platform/problem.ts";
import { sealKey } from "../../platform/sealed-key.ts";
import type { Resource } from "../skills/server-skills.schemas.ts";
import { accountOf, chosenWith, openGrant, place, resolveConnection } from "./access.service.ts";
import type { Grant } from "./connections.repository.ts";
import { catalog } from "./connections.schemas.ts";
import type { ToolInput } from "./connections.schemas.ts";
import { checked } from "./connections.service.ts";
import type { Target, WithAccounts } from "./connections.service.ts";
import { isRefused } from "./mcp-session.client.ts";
import type { Outcome } from "./mcp-session.client.ts";
import { listCatalog, readSkillFile, callTool as sendTool } from "./mcp.client.ts";
import { issue, requestedScopes } from "./oauth.client.ts";

interface Access extends Target {
  reader: Reader;
  owner: ToolOwner;
}

type Expected = Pick<Grant, "id" | "revision">;

const disconnected = (scopes: Array<string>) => ({
  revision: randomUUID(),
  sealed: null,
  catalog: { tools: [], skills: [], skillProblem: null },
  scopes,
  startedAt: null,
});

function locked<T>(
  runtime: Runtime,
  target: Access,
  expected: Expected,
  work: (records: WorkspaceRecords, server: WithAccounts, row: Grant, now: Date) => Promise<T>,
) {
  return enterAs(runtime.database, target.workspaceId, target.reader, async ({ records }) => {
    const now = await records.connections.lock(expected.id);
    const server = await records.connections.server(target.serverId);
    const row = server && resolveConnection(server, target.owner);
    if (!now || !server || !row || row.id !== expected.id || row.revision !== expected.revision) {
      throw new Problem("changed_elsewhere");
    }
    return work(records, server, row, now);
  });
}

const CLAIM_MS = 20_000;

/** The claim commits before the exchange. A lost reply can mean the token was already spent. */
async function accessToken(
  runtime: Runtime,
  target: Access,
  expected: Expected,
  signal: AbortSignal,
  rejected?: string | null,
) {
  const deadline = performance.now() + CLAIM_MS;
  for (;;) {
    signal.throwIfAborted();
    const result = await locked(
      runtime,
      target,
      expected,
      async ({ connections }, server, row, now) => {
        const grant = openGrant(runtime, server, row);
        if (!grant) {
          throw new Problem("sign_in_failed");
        }
        if (row.startedAt && now.getTime() - row.startedAt.getTime() < CLAIM_MS) {
          return { kind: "wait" } as const;
        }
        const { token, expires, registration, refresh, requestId } = grant;
        if (
          !row.startedAt &&
          token !== rejected &&
          (expires === null || expires > now.getTime() + (refresh ? 60_000 : 0))
        ) {
          return { kind: "ready", server, token, refreshable: !!refresh } as const;
        }
        if (row.startedAt || !refresh || !registration) {
          await connections.update(row, disconnected(row.scopes));
          return { kind: "reconnect" } as const;
        }
        await connections.update(row, { startedAt: now });
        return { kind: "refresh", now, registration, refresh, requestId, row, server } as const;
      },
    );
    if (result.kind === "ready") {
      return result;
    }
    if (result.kind === "reconnect") {
      throw new Problem("sign_in_failed");
    }
    if (result.kind === "wait") {
      if (performance.now() > deadline) {
        throw new Problem("server_unavailable");
      }
      await wait(100, undefined, { signal });
      continue;
    }
    const renewed = await issue(
      runtime,
      result.registration,
      { grant_type: "refresh_token", refresh_token: result.refresh },
      result.row.scopes,
    ).catch((error: unknown) =>
      isProblem(error) && error.code === "server_unavailable" ? ("outage" as const) : null,
    );
    await locked(runtime, target, expected, async ({ connections }, server, row) => {
      if (row.startedAt?.getTime() !== result.now.getTime()) {
        throw new Problem("changed_elsewhere");
      }
      if (renewed === "outage") {
        return connections.update(row, { startedAt: null });
      }
      if (!renewed) {
        return connections.update(row, disconnected(row.scopes));
      }
      const sealed = sealKey(
        runtime.encryptionSecret,
        place(server, row),
        JSON.stringify({ ...renewed.credentials, requestId: result.requestId }),
      );
      return connections.update(row, { sealed, startedAt: null, scopes: renewed.scopes });
    });
    if (renewed === "outage") {
      throw new Problem("server_unavailable");
    }
    if (!renewed) {
      throw new Problem("sign_in_failed");
    }
    return { server: result.server, token: renewed.credentials.token, refreshable: true };
  }
}

/** Only discovery may start over. The call's own answer always wins, even if the account changed. */
async function withAccount<T>(
  runtime: Runtime,
  target: Access,
  expected: Expected,
  signal: AbortSignal,
  request: (server: WithAccounts, token: string | null) => Promise<T>,
) {
  let rejected: string | null | undefined;
  for (;;) {
    const { server, token, refreshable } = await accessToken(
      runtime,
      target,
      expected,
      signal,
      rejected,
    );
    try {
      return await request(server, token);
    } catch (error) {
      if (!isRefused(error)) {
        throw error;
      }
      if (error.status === 401 && refreshable && !error.answer && rejected === undefined) {
        rejected = token;
        continue;
      }
      const needsScope =
        error.status === 403 && /\berror="?insufficient_scope\b/iu.test(error.challenge);
      if (needsScope || (error.status === 401 && !refreshable)) {
        await locked(runtime, target, expected, ({ connections }, _server, row) => {
          const extra = requestedScopes(error.challenge) ?? [];
          return connections.update(
            row,
            disconnected([...new Set([...row.scopes, ...extra])].slice(0, 64)),
          );
        }).catch((error_: unknown) => {
          throw error.answer ? error : error_;
        });
        if (error.answer) {
          error.answer.text += " Reconnect " + server.name + " to use this account again.";
        }
      }
      if (error.answer) {
        throw error;
      }
      throw new Problem(needsScope || error.status === 401 ? "sign_in_failed" : "forbidden");
    }
  }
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
    { workspaceId, userId, lock: action.kind === "refresh" ? "shared" : true },
    async (entry) => {
      const { row, server } = await checked(entry, serverId, input);
      if (!row) {
        throw new Problem("not_found");
      }
      const { connections } = entry.records;
      if (action.kind === "inherit") {
        if (owner.kind !== "agent" || server.agentId) {
          throw new Problem("invalid");
        }
        const agentServer = await entry.records.actingAs(owner, () => connections.server(serverId));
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
        return row;
      }
      return null;
    },
  );
  if (initial) {
    const access = { ...target, reader: { userId }, owner };
    const tools = await withAccount(runtime, access, initial, signal, (server, token) =>
      listCatalog(runtime, server, token, signal),
    ).catch(async (error: unknown) => {
      if (isProblem(error) && error.code === "server_unavailable") {
        await noteAvailability(runtime, access, initial, false);
      }
      throw error;
    });
    await locked(runtime, access, initial, async ({ connections }, _server, row, now) => {
      if (row.checkedAt.getTime() !== initial.checkedAt.getTime()) {
        throw new Problem("changed_elsewhere");
      }
      await connections.update(row, { catalog: tools, checkedAt: now });
    });
  }
  return null;
}

export interface AgentWork extends Target {
  reader: Reader;
  agentId: string;
  version: number;
}
const ownerFor = (reader: Reader): ToolOwner =>
  "agentId" in reader ? { kind: "agent", agentId: reader.agentId } : { kind: "me" };

function asAgent(work: AgentWork): Access {
  const { reader } = work;
  if ("agentId" in reader && reader.agentId !== work.agentId) {
    throw new Problem("forbidden");
  }
  return {
    ...work,
    owner: ownerFor(reader),
  };
}

const away = "Server unavailable. Refresh its account to try again.";

async function noteAvailability(
  runtime: Runtime,
  target: Access,
  expected: Expected,
  available: boolean,
) {
  await locked(runtime, target, expected, async ({ connections }, _server, row) => {
    const saved = catalog.parse(row.catalog);
    if (saved.skills.length && (available ? saved.skillProblem === away : !saved.skillProblem)) {
      await connections.update(row, {
        catalog: {
          ...saved,
          skillProblem: available ? null : away,
        },
      });
    }
  });
}

export async function readResource(
  runtime: Runtime,
  target: Target & { reader: Reader },
  expected: Expected,
  file: Resource,
  signal: AbortSignal,
) {
  const access = { ...target, owner: ownerFor(target.reader) };
  try {
    return await withAccount(runtime, access, expected, signal, async (server, token) => {
      const bytes = await readSkillFile(runtime, server, token, signal, file);
      const row = resolveConnection(server, access.owner);
      if (row && catalog.parse(row.catalog).skillProblem === away) {
        await noteAvailability(runtime, access, expected, true);
      }
      return bytes;
    });
  } catch (error) {
    if (isProblem(error) && error.code === "server_unavailable") {
      await noteAvailability(runtime, access, expected, false);
    }
    throw error;
  }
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
  const selected = tools.filter((tool) => tool.serverId === serverId && tool.name === name);
  const {
    bindings: [binding],
  } = await chosenWith(records, agent, selected);
  if (!binding?.server) {
    throw new Problem("changed_elsewhere");
  }
  if (binding.reason !== null) {
    return { kind: "blocked", text: "Not sent. " + binding.reason } as const;
  }
  return {
    kind: "ready",
    name,
    revision: binding.row.revision,
    connectionId: binding.row.id,
    fingerprint: binding.item.fingerprint,
  } as const;
}
type Prepared = Extract<Awaited<ReturnType<typeof prepareCall>>, { kind: "ready" }>;

/** Blocked means no dispatch, even if Stop arrived just after markSent committed. */
export async function callTool(
  runtime: Runtime,
  work: AgentWork,
  proposal: Omit<Prepared, "kind">,
  input: ToolInput,
  signal: AbortSignal,
  markSent: (check: (records: WorkspaceRecords) => Promise<boolean>) => Promise<boolean>,
  progress?: (value: number) => void,
): Promise<Outcome> {
  const target = asAgent(work);
  const expected = { id: proposal.connectionId, revision: proposal.revision };
  try {
    return await withAccount(runtime, target, expected, signal, (server, token) =>
      sendTool(runtime, server, token, signal, {
        name: proposal.name,
        fingerprint: proposal.fingerprint,
        input,
        ...(progress ? { progress } : null),
        beforeSend: () =>
          markSent(async (records) => {
            if (!(await records.connections.lock(expected.id))) {
              return false;
            }
            const fresh = await prepareCall(records, work, proposal.name);
            return (
              fresh.kind === "ready" &&
              fresh.revision === expected.revision &&
              fresh.connectionId === expected.id &&
              fresh.fingerprint === proposal.fingerprint &&
              !signal.aborted
            );
          }),
      }),
    );
  } catch (error) {
    if (isRefused(error) && error.answer) {
      return error.answer;
    }
    const message =
      isProblem(error) && error.code === "sign_in_failed"
        ? "Reconnect this account."
        : isProblem(error) && error.code === "changed_elsewhere"
          ? "The account or tool changed."
          : signal.aborted
            ? "Stopped."
            : "Server unavailable. Try again later.";
    return {
      kind: "blocked",
      text: "Not sent. " + message,
    };
  }
}
