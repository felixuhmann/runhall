import { commandOutput, problemStatus } from "@company/computer";
import type { CommandNow } from "@company/shared";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { enter } from "../../database/gate.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { Problem } from "../../platform/problem.ts";
import { isNobody, isRefused, oldestCommand, pathOf, sendTo } from "./computer.client.ts";
import { destination, outcomeOf, plain, readCommandId, runInput, TAIL } from "./receipts.text.ts";

/** A command that this thread sent, by the name that the model gave it, and where it went. */
export async function findCommand({ runs }: WorkspaceRecords, conversationId: string, id: string) {
  const place = readCommandId(id);
  const call = place && (await runs.callOf(conversationId, place));
  const sent =
    place &&
    call?.toolName === "run_command" &&
    (await runs.sent(conversationId, { ...place, toolCallId: call.toolCallId }));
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
