import { createHash } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { chosenTools } from "@company/shared";
import { jsonSchema, tool } from "ai";
import type { ToolSet } from "ai";
import { enterAs } from "../../database/gate.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { TICK_MS } from "../models/request.client.ts";
import type { Claim } from "../runs/claims.repository.ts";
import type { Outside, Write } from "../tools/tool.ts";
import { chosenWith } from "./access.service.ts";
import { callTool } from "./accounts.service.ts";
import { aliasOf, invalidInput, searchInput, searchTools } from "./connected-tools.rules.ts";
import { schema, snapshot, wrapper } from "./connections.schemas.ts";
import type { Connected, ServerSkill, ToolInput } from "./connections.schemas.ts";

type Agent = NonNullable<Awaited<ReturnType<WorkspaceRecords["agents"]["agentOf"]>>>;

type Binding = Extract<
  Awaited<ReturnType<typeof chosenWith>>["bindings"][number],
  { reason: null }
>;

function toConnected({ row, server, item, choice: { serverId, name } }: Binding): Connected {
  const ofAgent = row.agentId ? "Agent account" : "Workspace default";
  return {
    ...item,
    serverId,
    server,
    connectionId: row.id,
    revision: row.revision,
    label: row.label,
    account: row.userId ? "Personal account" : ofAgent,
    alias: aliasOf(serverId, name),
  };
}

const skillsOf = ({ row, entries, server, choice: { serverId } }: Binding): Array<ServerSkill> =>
  entries.map((entry) => {
    const suffix = createHash("sha256")
      .update(row.id + entry.uri)
      .digest("hex")
      .slice(0, 12);
    return {
      serverId,
      server,
      connectionId: row.id,
      revision: row.revision,
      name: entry.frontmatter.name + "@" + suffix,
      description: server + " (outside information) · " + entry.frontmatter.description,
      manifest: entry,
    };
  });

/** Discovery is per account. A restart or a later step must never substitute another account. */
export async function toolsAtStart(records: WorkspaceRecords, claim: Claim, agent: Agent) {
  if (agent.connected !== null) {
    return snapshot.parse(agent.connected);
  }
  const chosen = chosenTools.parse(agent.tools);
  const { bindings, accounts } = await chosenWith(records, agent, chosen, true);
  const ready = bindings.filter((binding) => binding.reason === null);
  const reasons = bindings.flatMap(({ reason }) => reason ?? []);
  const servers = new Map(ready.map((it) => [it.choice.serverId, it]));
  const result = {
    accounts,
    tools: ready.map(toConnected),
    skills: [...servers.values()].flatMap(skillsOf),
    unavailable: [...new Set(reasons)],
  };
  await records.claims.pinTools(claim, result);
  return result;
}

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
    ([name, group]) => name + " (" + (group?.length ?? 0) + ")",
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

const titleOf = ({ server, name }: Connected) => server + " · " + name;

/** The arguments that the tool requires come first, then by name. */
function fieldsOf({ inputSchema: { required } }: Connected, input: ToolInput) {
  const first = new Set(Array.isArray(required) ? required : []);
  return Object.entries(input)
    .toSorted(
      ([a], [b]) => Number(first.has(b)) - Number(first.has(a)) || (a < b ? -1 : Number(a > b)),
    )
    .map(([name, value]) => ({
      name,
      isText: typeof value === "string",
      value: typeof value === "string" ? value : JSON.stringify(value),
    }));
}

/** Shows the call in the thread while it runs, and stops it once the run has to stop. */
async function sendWatched(
  item: Connected,
  input: ToolInput,
  claim: Claim,
  version: number,
  { agentId, job, runtime, reader, signal, markSent }: Parameters<Outside["send"]>[0],
) {
  const { workspaceId } = job;
  const work = { agentId, reader, workspaceId, serverId: item.serverId, version };
  const end = new AbortController();
  const until = AbortSignal.any([signal, end.signal]);
  let progress: number | null = null;
  // Pace writes even when progress is frequent, and notice Stop even if no reply comes.
  const watch = async () => {
    while (!until.aborted) {
      await sleep(TICK_MS, undefined, { signal: until });
      const held = await enterAs(runtime.database, workspaceId, reader, ({ records }) =>
        records.claims.saveDraft(claim, {
          text: "",
          lookups: [],
          doing: { title: titleOf(item), progress },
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
  return answer;
}

export function connectedCall(
  item: Connected,
  given: unknown,
  claim: Claim,
  version: number,
): Outside | Write {
  const { account, label } = item;
  const title = titleOf(item);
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
  return {
    kind: "outside",
    exclusive: false,
    repeats: false,
    card: async () => ({
      title,
      content: { kind: "connected", account, label, fields: fieldsOf(item, input) },
    }),
    send: async (context) => {
      const answer = await sendWatched(item, input, claim, version, context);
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
