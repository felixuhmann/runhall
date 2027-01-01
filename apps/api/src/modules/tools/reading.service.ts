import { isDeepStrictEqual } from "node:util";
import { chosenTools } from "@company/shared";
import { asSchema } from "ai";
import type { z } from "zod";
import type { Runtime } from "../../app/runtime.ts";
import type { Reader } from "../../database/actors.ts";
import { enterAs } from "../../database/gate.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { isProblem } from "../../platform/problem.ts";
import { chosenWith } from "../connections/access.service.ts";
import { callTool } from "../connections/accounts.service.ts";
import { aliasOf, invalidInput } from "../connections/connected-tools.rules.ts";
import { schema } from "../connections/connections.schemas.ts";
import type { Shown } from "./answers.rules.ts";
import type { NoAnswer, NotRead } from "./changes.rules.ts";
import { ruleOf } from "./registry.ts";
import type { AgentTools } from "./registry.ts";
import type { RunContext, ToolSpec } from "./tool.ts";
import { defaultRule } from "./tools.rules.ts";

/** The clock waits for no server longer than this. */
const LONGEST_MS = 60_000;
/** Every run changes what these show, or they need the thread of a run. */
const ABOUT_RUNS = new Set(["find_threads", "read_thread", "find_routines", "read_routine"]);
/** A reading call belongs to no thread. No tool that it can use asks for one. */
const NO_THREAD = "00000000-0000-0000-0000-000000000000";

export interface Reads {
  workspaceId: string;
  agentId: string;
  /** Who reads in the threads of the routine. The call has the same access. */
  reader: Reader;
  /** Null for one that is only about to be added. */
  routineId: string | null;
  /** As the agent calls it. */
  tool: string;
  input: z.core.util.JSONType;
}

export type Answer =
  | {
      kind: "read";
      shown: Shown;
      /** Of the tool, as people know it. */
      name: string;
      /** Null for a tool of Runhall. */
      serverId: string | null;
      /** Why the same call could not be made any more, now that its answer is about to be used. */
      lostNow: (records: WorkspaceRecords) => Promise<NoAnswer | null>;
    }
  | NoAnswer;

/** What a server or a tool said about it stays out, because people and agents of a shared thread read it. */
const notRead = (because: NotRead, reason: string): NoAnswer => ({
  kind: "not_read",
  because,
  reason,
});

const NO_AGENT = "Whoever the routine is for can no longer use its agent.";
const NOT_ON = "A routine can only look with a tool whose rule is On.";

/** Nobody works for a person who can no longer use the agent. */
export const hasPerson = async ({ threads }: WorkspaceRecords, reader: Reader) =>
  !("agentId" in reader) ||
  !reader.privateTo ||
  (await threads.people(reader.agentId)).some(({ userId }) => userId === reader.privateTo);

/** Whether the agent may use the tool without asking anyone. */
export async function isOn(
  { toolRules }: WorkspaceRecords,
  tools: AgentTools,
  { agentId, reader, routineId, tool }: Pick<Reads, "agentId" | "reader" | "routineId" | "tool">,
  initial?: "on" | "ask",
) {
  const place = { userId: "userId" in reader ? reader.userId : null, threads: [], routineId };
  return ruleOf(tools, await toolRules.of(agentId), tool, place, initial) === "on";
}

/** The connected tool behind the name, ready to be called, or why it is not. */
async function connectedFor(records: WorkspaceRecords, tools: AgentTools, reads: Reads) {
  const [agent] = await records.agents.usable(reads.agentId);
  if (!agent || !(await hasPerson(records, reads.reader))) {
    return notRead("not_allowed", NO_AGENT);
  }
  const chosen = chosenTools
    .parse(agent.tools)
    .filter(({ serverId, name }) => aliasOf(serverId, name) === reads.tool);
  const {
    bindings: [binding],
    accounts: [account],
  } = await chosenWith(records, agent, chosen);
  if (!binding) {
    return notRead("gone", "Its agent does not have the tool with which it looks.");
  }
  if (binding.reason !== null) {
    const isSignedOut = binding.server !== null && account?.connected === false;
    return notRead(isSignedOut ? "signed_out" : "gone", binding.reason);
  }
  const { server, item, row, choice } = binding;
  const title = `${server} · ${item.name}`;
  if (!item.readOnly) {
    return notRead("not_allowed", `${title}. The server does not say that it only reads.`);
  }
  if (!(await isOn(records, tools, reads, defaultRule(item.readOnly)))) {
    return notRead("not_allowed", `${title}. ${NOT_ON}`);
  }
  return {
    kind: "ready",
    title,
    item,
    serverId: choice.serverId,
    version: agent.number,
    proposal: {
      name: item.name,
      fingerprint: item.fingerprint,
      connectionId: row.id,
      revision: row.revision,
    },
  } as const;
}

async function readConnected(runtime: Runtime, reads: Reads, signal: AbortSignal): Promise<Answer> {
  const { workspaceId, agentId, reader } = reads;
  const { database, tools } = runtime;
  const look = () =>
    enterAs(database, workspaceId, reader, ({ records }) => connectedFor(records, tools, reads));
  const found = await look();
  if (found.kind === "not_read") {
    return found;
  }
  const { title, item, serverId, version, proposal } = found;
  const input = schema.safeParse(reads.input).data;
  if (!input) {
    return notRead("invalid", `${title}. Its input is too large or no object.`);
  }
  const problem = invalidInput(item.inputSchema, input);
  if (problem) {
    return notRead("invalid", `${title}. ${problem}`);
  }
  const outcome = await callTool(
    runtime,
    { workspaceId, serverId, agentId, reader, version },
    proposal,
    input,
    signal,
    (check) =>
      enterAs(database, workspaceId, reader, async ({ records }) => {
        const now = await connectedFor(records, tools, reads);
        return now.kind === "ready" && check(records);
      }),
  );
  if (outcome.kind === "success") {
    return outcome.truncated
      ? notRead("too_much", `${title}. Its answer is too long to be compared.`)
      : {
          kind: "read",
          shown: outcome.shown,
          name: title,
          serverId,
          lostNow: async (records) => {
            const now = await connectedFor(records, tools, reads);
            if (now.kind === "not_read") {
              return now;
            }
            // Of another account or another tool, which the next look asks.
            return isDeepStrictEqual(now.proposal, proposal)
              ? null
              : notRead("away", `${title}. Its account or the tool changed while it answered.`);
          },
        };
  }
  if (signal.aborted) {
    return notRead("too_long", `${title}. The server took too long to answer.`);
  }
  // The call itself can find out that the account is signed out, and it says so there.
  const now = await look();
  if (now.kind === "not_read") {
    return now;
  }
  if (outcome.kind === "failed") {
    return notRead("refused", `${title}. The server refused to answer.`);
  }
  // Someone may have reconnected the account just now, and then the next look works.
  const isAsBefore = isDeepStrictEqual(now.proposal, proposal);
  return outcome.kind === "blocked" && outcome.why === "changed" && isAsBefore
    ? notRead(
        "gone",
        `${title}. The tool or its account changed. Refresh its account and check the agent’s tools.`,
      )
    : notRead("away", `${title}. The server did not answer.`);
}

async function readOwn(
  runtime: Runtime,
  reads: Reads,
  spec: Extract<ToolSpec, { effect: "read" }>,
  signal: AbortSignal,
): Promise<Answer> {
  const { workspaceId, agentId, reader, input } = reads;
  const title = spec.setting?.title ?? reads.tool;
  const lostNow = async (records: WorkspaceRecords) => {
    if (!(await records.agents.canUse(agentId)) || !(await hasPerson(records, reader))) {
      return notRead("not_allowed", NO_AGENT);
    }
    return (await isOn(records, runtime.tools, reads))
      ? null
      : notRead("not_allowed", `${title}. ${NOT_ON}`);
  };
  const lost = await enterAs(runtime.database, workspaceId, reader, ({ records }) =>
    lostNow(records),
  );
  if (lost) {
    return lost;
  }
  const context: RunContext = {
    runtime,
    reader,
    job: { workspaceId, conversationId: NO_THREAD, runId: NO_THREAD },
    agentId,
    skills: [],
    loads: null,
    serverSkills: [],
    serverAccess: new Map(),
    signal,
    readsPictures: false,
    onDevice: false,
  };
  const { inputSchema, execute } = spec.tool(context, async () => false);
  const given = await asSchema(inputSchema).validate?.(input);
  if (!execute || !given) {
    throw new Error("Not a reading tool: " + reads.tool);
  }
  if (!given.success) {
    return notRead("invalid", `${title}. ${given.error.message}`);
  }
  const output: unknown = await execute(given.value, {
    toolCallId: reads.tool,
    messages: [],
    abortSignal: signal,
    context: {},
  });
  // A sentence in place of an answer says why there is none.
  return typeof output === "string"
    ? notRead("refused", `${title}. It found nothing to look at.`)
    : {
        kind: "read",
        shown: { data: JSON.stringify(output), blocks: [] },
        name: title,
        serverId: null,
        lostNow,
      };
}

/**
 * One call of a reading tool for a routine, as its agent and with the access of its reader. It needs no
 * run and no model, and nobody is asked. It opens its own transactions and holds none while a server
 * answers, which it does `within` so many milliseconds. It only throws when `stop` ends it or Runhall
 * itself fails.
 */
export async function readFor(
  runtime: Runtime,
  reads: Reads,
  stop: AbortSignal,
  within = LONGEST_MS,
): Promise<Answer> {
  const signal = AbortSignal.any([
    stop,
    AbortSignal.timeout(Math.min(within, runtime.limits.toolTotal)),
  ]);
  const own = runtime.tools.get(reads.tool)?.spec;
  if (own && (own.effect !== "read" || !own.setting || ABOUT_RUNS.has(reads.tool))) {
    return notRead("not_allowed", `A routine cannot look with ${reads.tool}.`);
  }
  try {
    return own?.effect === "read"
      ? await readOwn(runtime, reads, own, signal)
      : await readConnected(runtime, reads, signal);
  } catch (error) {
    if (isProblem(error) && (error.code === "not_found" || error.code === "forbidden")) {
      return notRead("not_allowed", NO_AGENT);
    }
    throw error;
  } finally {
    stop.throwIfAborted();
  }
}
