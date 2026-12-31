import type { WorkspaceRecords } from "../../database/records.ts";
import { oldestCommand } from "../computers/computer.client.ts";
import { commandId } from "../computers/computers.schemas.ts";
import { stoppedReceipt } from "../computers/receipts.text.ts";
import { stopMacCalls } from "../devices/calls.service.ts";
import type { RunKey } from "./events.repository.ts";
import { STOPPED, UNKNOWN } from "./requests.text.ts";
import { OPEN } from "./runs.rules.ts";
import type { Latest } from "./tasks.service.ts";
import { transition } from "./tasks.service.ts";

/**
 * Nobody decides any more, and a call that someone allowed does not run. Needs the lock on `run`.
 * The history says so, because the agent was told that both would come.
 */
async function closeRequests(
  { requests, events }: WorkspaceRecords,
  run: RunKey,
  because: "stopped" | "expired",
) {
  const closed = await (because === "expired"
    ? requests.expire(run.conversationId)
    : requests.close(run.conversationId));
  for (const { id, step, call, tool } of closed) {
    const content = { requestId: id, step, call, tool, because };
    await events.append(run, { kind: "closed", content });
  }
  return closed.length > 0;
}

/**
 * An allowed call that Stop came before never runs, also not in a later run. Stop also ends the
 * command that the run waits for. Nobody knows what became of any other call that was sent, because
 * a stopped run might never get another worker to finish it.
 */
async function dropDueCalls(records: WorkspaceRecords, run: RunKey, awaited: Latest["awaited"]) {
  const { requests, events } = records;
  for (const due of await requests.due(run.conversationId)) {
    const { id: requestId, step, call, toolCallId, tool, decidedBy: by } = due;
    const hasRun = (await events.callState(run.conversationId, due, true)) === "sent";
    const ended = hasRun && awaited?.id === commandId(due) ? stoppedReceipt(awaited) : null;
    const output = ended ?? (hasRun ? UNKNOWN : STOPPED);
    if (by && (await requests.finish(requestId, output, ended !== null))) {
      const content = { requestId, step, call, toolCallId, tool, by, hasRun, output };
      await events.append(run, { kind: "made", content });
    }
  }
  await stopMacCalls(records, run, STOPPED);
}

/** Ends the commands of a thread and of every task below it, also of tasks that have finished. */
async function endCommands(records: WorkspaceRecords, conversationId: string) {
  const threads = [conversationId];
  for (const id of threads) {
    await records.asThreadReader(id, async () => {
      await records.computers.endCommands({ conversationId: id }, oldestCommand());
      const below = await records.tasks.from(id);
      threads.push(...below.flatMap((it) => it.conversationId ?? []));
    });
  }
}

/**
 * Needs the exclusive workspace lock. No descendant can start a task or wake while we walk down.
 * The cards of tasks close with them. Those of an ordinary thread stay, because its run has usually
 * ended by then. With `expired` they close too, because nobody waits for that work any more. An answer
 * that only waited for its cards stays complete.
 */
export async function stopTree(
  records: WorkspaceRecords,
  conversationId: string,
  expected?: string,
  because: "stopped" | "expired" = "stopped",
) {
  const { runs, tasks } = records;
  const stop = async (id: string, runId?: string) => {
    const run = await runs.hold(id);
    if (!run || (runId && run.id !== runId)) {
      return null;
    }
    const key = { conversationId: id, runId: run.id };
    // Nobody can settle a thread that works, so an agent did that for when its work ends.
    if ((await records.threads.holds(id)).some(({ kind }) => kind !== "card")) {
      await records.threads.unsettle(id);
    }
    const edge = runId ? await tasks.of(id) : null;
    await dropDueCalls(records, key, run.awaited);
    const isTask = !runId || (edge !== null && !edge.endedAt);
    const isClosed =
      (isTask || because === "expired") && (await closeRequests(records, key, because)) && isTask;
    const children = await tasks.stop(id);
    const finished = await tasks.open(id);
    await tasks.report(finished.map((it) => it.id));
    await transition(records, id, () =>
      runs.stop(key, children.length || finished.length || isClosed ? [...OPEN, "complete"] : OPEN),
    );
    return children.flatMap((it) => it.conversationId ?? []);
  };
  const threads = expected ? await stop(conversationId, expected) : [conversationId];
  if (!threads) {
    return;
  }
  for (const child of threads) {
    await records.asThreadReader(child, async () => {
      threads.push(...((await stop(child)) ?? []));
    });
  }
  await endCommands(records, conversationId);
}
