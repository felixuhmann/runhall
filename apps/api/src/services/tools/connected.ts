import { createHash } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { chosenTools } from "@company/shared";
import { jsonSchema, tool } from "ai";
import type { ToolSet } from "ai";
import { z } from "zod";
import { aliasOf, searchInput, searchTools } from "../../domain/connected.ts";
import { manifest } from "../../domain/server-skills.ts";
import type { Reader } from "../../repositories/database.ts";
import type { Claim } from "../../repositories/run-records.ts";
import type { WorkspaceRecords } from "../../repositories/workspace-records.ts";
import { enterAs } from "../gate.ts";
import { TICK_MS } from "../model-request.ts";
import { resolveConnection } from "../connections.ts";
import { callTool, ownerFor } from "../tool-accounts.ts";
import { catalog, invalidInput, schema } from "../tool-gateway.ts";
import type { Outside, Write } from "./tool.ts";

const connected = catalog.shape.tools.element.extend({
  serverId: z.uuid(),
  server: z.string(),
  label: z.string(),
  connectionId: z.uuid(),
  revision: z.uuid(),
  account: z.string(),
  alias: z.string(),
  version: z.int(),
});
const serverSkill = connected
  .pick({ serverId: true, server: true, connectionId: true, revision: true })
  .extend({
    name: z.string(),
    description: z.string(),
    manifest,
  });
export type ServerSkill = z.infer<typeof serverSkill>;
export const snapshot = z.object({
  tools: z.array(connected),
  skills: z.array(serverSkill),
  unavailable: z.array(z.string()),
});
export type Connected = z.infer<typeof connected>;
type Agent = NonNullable<Awaited<ReturnType<WorkspaceRecords["runs"]["agentOf"]>>>;

/** Discovery is per account. A restart or a later step must never substitute another account. */
export async function toolsAtStart(
  records: WorkspaceRecords,
  reader: Reader,
  claim: Claim,
  agent: Agent,
) {
  if (agent.connected !== null) {
    return snapshot.parse(agent.connected);
  }
  const chosen = chosenTools.parse(agent.tools);
  if (!chosen.length) {
    return { tools: [], skills: [], unavailable: [] };
  }
  const skills: Array<ServerSkill> = [];
  const tools: Array<Connected> = [];
  const unavailable = new Set<string>();
  const byServer = Map.groupBy(chosen, (item) => item.serverId);
  const servers = await records.connections.servers([...byServer.keys()]);
  for (const [serverId, selected] of byServer) {
    const server = servers.find((it) => it.id === serverId);
    if (!server) {
      unavailable.add("A selected tool server was removed.");
      continue;
    }
    const row = resolveConnection(server, ownerFor(reader));
    if (!row?.sealed) {
      unavailable.add(
        server.name +
          " · " +
          (row?.label ?? "No account") +
          ". Connect this account to use its tools.",
      );
      continue;
    }
    const count = tools.length;
    const known = catalog.parse(row.catalog);
    const found = new Map(known.tools.map((item) => [item.name, item]));
    for (const { name, fingerprint } of selected) {
      const item = found.get(name);
      if (item?.fingerprint !== fingerprint) {
        unavailable.add(
          server.name +
            " · " +
            row.label +
            ". A selected tool changed or is no longer available. Check the agent’s tools.",
        );
        continue;
      }
      tools.push({
        ...item,
        serverId,
        server: server.name,
        connectionId: row.id,
        revision: row.revision,
        label: row.label,
        account: row.userId
          ? "Personal account"
          : row.agentId
            ? "Agent account"
            : "Workspace default",
        alias: aliasOf(serverId, name),
        version: agent.version,
      });
    }
    if (tools.length > count) {
      for (const entry of known.skills) {
        const suffix = createHash("sha256")
          .update(row.id + entry.uri)
          .digest("hex")
          .slice(0, 12);
        skills.push({
          serverId,
          server: server.name,
          connectionId: row.id,
          revision: row.revision,
          name: entry.frontmatter.name + "@" + suffix,
          description: server.name + " (outside information) · " + entry.frontmatter.description,
          manifest: entry,
        });
      }
    }
  }
  const result = { tools, skills, unavailable: [...unavailable] };
  await records.runs.pinTools(claim, result);
  return result;
}

const wrapper = z.object({ name: z.string(), arguments: z.record(z.string(), z.json()) });

export function connectedTools(tools: Array<Connected>): ToolSet {
  const definitions = tools.map(({ alias, server, name, description, inputSchema }) => ({
    name: alias,
    description: server + " · " + name + ". " + description,
    parameters: inputSchema,
  }));
  if (JSON.stringify(definitions).length <= 40_000) {
    return Object.fromEntries(
      definitions.map(({ name, description, parameters }) => [
        name,
        tool({ description, inputSchema: jsonSchema(parameters) }),
      ]),
    );
  }
  const counts = Object.entries(Object.groupBy(tools, (it) => it.server)).map(
    ([name, group]) => name + " (" + group?.length + ")",
  );
  return {
    mcp_search: tool({
      description:
        "Find a connected tool by action, such as send email. Give an exact name to see its inputs. To list a server’s tools, use an empty query and server. Continue with from set to next. Servers: " +
        counts.join(", "),
      inputSchema: searchInput,
      execute: async (input) => searchTools(tools, input),
    }),
    mcp_call: tool({
      description:
        "Run one connected tool. Give its exact name from mcp_search and arguments matching its input schema. Prepare everything first, then make one final call.",
      inputSchema: wrapper,
    }),
  };
}

/** Resolve the wrapper before comparing cards or applying rules. Never route a built-in through it. */
export function unwrap(name: string, input: unknown, tools: Array<Connected>) {
  const call = name === "mcp_call" && wrapper.safeParse(input).data;
  return call && tools.some((it) => it.alias === call.name)
    ? { name: call.name, input: call.arguments }
    : { name, input };
}

function fieldValue(value: z.core.util.JSONType): string {
  if (typeof value === "boolean") {
    return value ? "Yes" : "No";
  }
  if (typeof value === "string" && value.trim()) {
    return value;
  }
  if (
    Array.isArray(value) &&
    value.length &&
    value.every((item) => typeof item === "string" && item.trim() && !item.includes("\n"))
  ) {
    return value.map((item) => "• " + item).join("\n");
  }
  return JSON.stringify(value, null, 2);
}

export function connectedCall(item: Connected, given: unknown, claim: Claim): Outside | Write {
  const { name, server, serverId, account, label, version, connectionId, revision, fingerprint } =
    item;
  const title = server + " · " + name;
  const input = schema.safeParse(given).data;
  const invalid = input && invalidInput(item.inputSchema, input);
  if (!input || invalid) {
    return {
      exclusive: false,
      agentIds: [],
      card: null,
      run: async () =>
        invalid ?? "Not sent. Give the tool’s arguments as an object of at most 64 KiB.",
    };
  }
  return {
    exclusive: false,
    card: async () => ({
      title,
      content: {
        kind: "fields",
        fields: [
          { name: "Server", value: server },
          { name: account, value: label },
          { name: "Tool", value: name },
          ...Object.entries(input).map(([field, value]) => ({
            name: field,
            value: fieldValue(value),
          })),
        ],
      },
    }),
    send: async ({ agentId, job, runtime, reader, signal, markSent }) => {
      if (!agentId) {
        throw new Error("Missing agent");
      }
      const work = { agentId, reader, workspaceId: job.workspaceId, serverId, version };
      const end = new AbortController();
      const until = AbortSignal.any([signal, end.signal]);
      let progress: number | null = null;
      // Pace writes even when progress is frequent, and notice Stop even if no reply comes.
      const watch = async () => {
        while (!until.aborted) {
          await sleep(TICK_MS, undefined, { signal: until });
          const held = await enterAs(runtime.database, job.workspaceId, reader, ({ records }) =>
            records.runs.saveDraft(claim, { text: "", lookups: [], doing: { title, progress } }),
          );
          if (!held) {
            end.abort();
          }
        }
      };
      const watching = watch().catch(() => end.abort());
      const answer = await callTool(
        runtime,
        work,
        item,
        input,
        until,
        (check) =>
          markSent({ serverId, connectionId, revision, fingerprint, name }, ({ records }) =>
            check(records),
          ),
        (value) => {
          progress = value;
        },
      ).finally(() => {
        end.abort();
      });
      await watching;
      const text = answer.kind === "failed" ? "Server error. " + answer.text : answer.text;
      return {
        output: {
          kind: "connected",
          title: title + " · " + label,
          status: answer.kind,
          text: text || "The server returned no text.",
        },
        isDone: answer.kind === "success",
      };
    },
  };
}
