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
import { chosenWith } from "../connections.ts";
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
  accounts: z.array(z.object({ name: z.string(), connected: z.boolean() })),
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
  agent: Agent | undefined,
) {
  const pinned = agent ? agent.connected : await records.runs.askTools(claim.runId);
  if (pinned !== null) {
    return snapshot.parse(pinned);
  }
  const chosen = agent ? chosenTools.parse(agent.tools) : [];
  const skills: Array<ServerSkill> = [];
  const tools: Array<Connected> = [];
  const unavailable = new Set<string>();
  const listed = new Set<string>();
  const { bindings, accounts } = await chosenWith(records, ownerFor(reader), chosen, true);
  for (const binding of bindings) {
    if (binding.reason !== null) {
      unavailable.add(binding.reason);
      continue;
    }
    const {
      row,
      entries,
      server,
      item,
      choice: { serverId, name },
    } = binding;
    tools.push({
      ...item,
      serverId,
      server,
      connectionId: row.id,
      revision: row.revision,
      label: row.label,
      account: row.userId
        ? "Personal account"
        : row.agentId
          ? "Agent account"
          : "Workspace default",
      alias: aliasOf(serverId, name),
    });
    if (!listed.has(serverId)) {
      listed.add(serverId);
      for (const entry of entries) {
        const suffix = createHash("sha256")
          .update(row.id + entry.uri)
          .digest("hex")
          .slice(0, 12);
        skills.push({
          serverId,
          server,
          connectionId: row.id,
          revision: row.revision,
          name: entry.frontmatter.name + "@" + suffix,
          description: server + " (outside information) · " + entry.frontmatter.description,
          manifest: entry,
        });
      }
    }
  }
  const result = { accounts, tools, skills, unavailable: [...unavailable] };
  await records.runs.pinTools(claim, result);
  return result;
}

const wrapper = z.object({ name: z.string(), arguments: z.record(z.string(), z.json()) });

export function connectedTools(pinned: Array<Connected>, tools: Array<Connected>): ToolSet {
  const definitions = pinned.map(({ alias, server, name, description, inputSchema }) => ({
    name: alias,
    description: server + " · " + name + ". " + description,
    parameters: inputSchema,
  }));
  if (JSON.stringify(definitions).length <= 40_000) {
    const allowed = new Set(tools.map((item) => item.alias));
    const direct: ToolSet = {};
    for (const { name, description, parameters } of definitions) {
      if (allowed.has(name)) {
        direct[name] = tool({ description, inputSchema: jsonSchema(parameters) });
      }
    }
    return direct;
  }
  if (!tools.length) {
    return {};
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

export function connectedCall(
  item: Connected,
  given: unknown,
  claim: Claim,
  version: number | null,
): Outside | Write {
  if (version === null) {
    throw new Error("Missing agent version for connected tool");
  }
  const { name, server, serverId, account, label } = item;
  const title = server + " · " + name;
  const input = schema.safeParse(given).data;
  const invalid = input && invalidInput(item.inputSchema, input);
  if (!input || invalid) {
    return {
      kind: "write",
      exclusive: false,
      agentIds: [],
      savesAgent: false,
      into: null,
      card: null,
      run: async () =>
        invalid ?? "Not sent. Give the tool’s arguments as an object of at most 64 KiB.",
    };
  }
  const required = item.inputSchema.required;
  const first = new Set(Array.isArray(required) ? required : []);
  return {
    kind: "outside",
    exclusive: false,
    repeats: false,
    card: async () => ({
      title,
      content: {
        kind: "connected",
        account,
        label,
        fields: Object.entries(input)
          .sort(([a], [b]) => {
            return Number(first.has(b)) - Number(first.has(a)) || (a < b ? -1 : Number(a > b));
          })
          .map(([field, value]) => ({
            name: field,
            isText: typeof value === "string",
            value: typeof value === "string" ? value : JSON.stringify(value),
          })),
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
            records.runs.saveDraft(claim, {
              text: "",
              lookups: [],
              doing: { title, progress },
              command: null,
            }),
          ).catch(() => undefined);
          if (held === false) {
            end.abort();
          }
        }
      };
      const watching = watch().catch(() => undefined);
      const answer = await callTool(
        runtime,
        work,
        item,
        input,
        until,
        (check) => markSent(null, ({ records }) => check(records)),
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
