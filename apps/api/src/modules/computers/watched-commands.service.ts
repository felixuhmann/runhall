import { createHash } from "node:crypto";
import { commandOutput, problemStatus } from "@company/computer";
import type { CommandNow } from "@company/shared";
import { z } from "zod";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { enter } from "../../database/gate.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { Problem } from "../../platform/problem.ts";
import { keepFile } from "../files/files.service.ts";
import type { Bringing, Dispatch, RunContext } from "../tools/tool.ts";
import { isNobody, isRefused, oldestCommand, pathOf, sendTo } from "./computer.client.ts";
import { destination, readCommandId, runInput } from "./computers.schemas.ts";
import { hostOf } from "./host.service.ts";
import type { AgentThread, Host } from "./host.service.ts";
import { plain, TAIL } from "./output.rules.ts";
import { outcomeOf } from "./receipts.text.ts";

/** A command that this thread sent, by the name that the model gave it, and where it went. */
export async function findCommand(
  { events }: WorkspaceRecords,
  conversationId: string,
  id: string,
) {
  const place = readCommandId(id);
  const call = place && (await events.callOf(conversationId, place));
  const sent =
    place &&
    call?.toolName === "run_command" &&
    (await events.sent(conversationId, { ...place, toolCallId: call.toolCallId }));
  return sent
    ? {
        runId: sent.runId,
        at: sent.at,
        command: runInput.parse(call.input).command,
        target: destination.parse(sent.detail),
      }
    : null;
}

interface Target {
  workspaceId: string;
  conversationId: string;
  commandId: string;
}

const LOOK_MS = 5000;
const unknown: CommandNow = { outcome: { kind: "unknown", problem: null }, output: "" };

/** Asks the computer itself, after the transaction. It never wakes one, because nothing runs there. */
async function ask(
  runtime: Runtime,
  actor: Actor,
  { workspaceId, conversationId, commandId: id }: Target,
  isStop: boolean,
): Promise<CommandNow> {
  const found = await enter(
    runtime.database,
    { userId: actor.id, workspaceId, lock: "shared" },
    async ({ records }) => {
      const command = await findCommand(records, conversationId, id);
      if (!command) {
        throw new Problem("not_found");
      }
      const { computerId, home } = command.target;
      const row = await records.computers.get(computerId);
      return command.at > oldestCommand() && row?.port && row.homeCreatedAt?.toISOString() === home
        ? { address: { id: row.id, port: row.port }, path: pathOf({ runId: command.runId, id }) }
        : null;
    },
  );
  if (!found) {
    return unknown;
  }
  const { address, path } = found;
  const signal = AbortSignal.timeout(LOOK_MS);
  try {
    if (isStop) {
      await (await sendTo(runtime, address, "DELETE", path, { signal })).body?.cancel();
    }
    const answer = await sendTo(runtime, address, "GET", `${path}?after=-${TAIL}`, { signal });
    if (isNobody(answer) || answer.status === problemStatus.not_found) {
      await answer.body?.cancel();
      return unknown;
    }
    const { state, output } = commandOutput.parse(await answer.json());
    return { outcome: outcomeOf(state), output: plain(output) };
  } catch (error) {
    // Anything else may be a busy computer, where the command still runs.
    if (isRefused(error)) {
      return unknown;
    }
    throw error;
  }
}

export const readCommand = (runtime: Runtime, actor: Actor, target: Target) =>
  ask(runtime, actor, target, false);

export const stopCommand = (runtime: Runtime, actor: Actor, target: Target) =>
  ask(runtime, actor, target, true);

export const onComputer = ({ runtime }: RunContext) => hostOf(runtime) !== null;

/** For a call of a tool offered on this computer. */
export function placeIn({ runtime, reader, job, agentId }: RunContext): {
  host: Host;
  thread: AgentThread;
} {
  const host = hostOf(runtime);
  if (!host) {
    throw new Error("Only a server with computers has these tools");
  }
  const { workspaceId, conversationId } = job;
  return { host, thread: { workspaceId, conversationId, agentId, reader } };
}

/** Repeating the call uses the same file and no second one. `parts` tell several of a call apart. */
export function fileIdOf(
  { job, step, call }: Pick<Dispatch, "job" | "step" | "call">,
  ...parts: Array<number>
): string {
  const hash = createHash("sha256")
    .update([job.conversationId, step, call, ...parts].join(" "))
    .digest("hex");
  return z
    .uuid()
    .parse(
      [
        hash.slice(0, 8),
        hash.slice(8, 12),
        "8" + hash.slice(13, 16),
        "8" + hash.slice(17, 20),
        hash.slice(20, 32),
      ].join("-"),
    );
}

/**
 * Keeps the files of each message that this call sends to other agents, or says which one is missing.
 * The call finds them by `fileIdOf` with the place of the message and that of the file in it.
 */
export async function bringFiles(
  context: Bringing,
  messages: Array<Array<string>>,
): Promise<string | null> {
  const wanted = messages.flatMap((paths, message) =>
    paths.map((path, index) => ({ id: fileIdOf(context, message, index), path })),
  );
  if (wanted.length === 0) {
    return null;
  }
  if (!hostOf(context.runtime)) {
    return "You have no computer, so you have no files to send. Nothing was sent.";
  }
  const { host, thread } = placeIn(context);
  for (const file of wanted) {
    const refused = await keepFile(host, thread, file, context.signal);
    if (refused !== null) {
      return `${file.path}: ${refused} Nothing was sent.`;
    }
  }
  return null;
}
