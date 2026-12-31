import type { Actor, Runtime } from "../../app/runtime.ts";
import type { Entry } from "../../database/gate.ts";
import { sendOnWork } from "./conversations.service.ts";
import type { HeldRun } from "./conversations.service.ts";
import type { WorkOn } from "./threads.rules.ts";
import { holdThread } from "./threads.service.ts";

/**
 * Lets a person give work on an issue, a company or a deal to these agents, in one transaction with
 * what they change there. Takes the locks that everyone takes: extra usage, the threads and then the agents.
 * Whoever calls this locks what the work is about after that, and has made sure before that nobody
 * else does this for the same thing, so that the second finds the thread that the first began.
 */
export async function reachAgents(
  runtime: Runtime,
  entry: Entry,
  actor: Actor,
  about: { on: WorkOn; title: string },
  agentIds: Array<string>,
) {
  const { threads, turns, agents } = entry.records;
  const held = new Map<string, { conversationId: string; run: HeldRun }>();
  if (agentIds.length > 0) {
    const working = await threads.workBy(agentIds, about.on);
    for (const { id } of working) {
      await turns.holdTree(id);
    }
    for (const { id, agentId } of working) {
      held.set(agentId, { conversationId: id, run: await holdThread(entry.records, id) });
    }
    await agents.lockShared(agentIds);
  }
  return (agentId: string, text: string) =>
    sendOnWork(runtime, entry, actor, { agentId, text, about }, held.get(agentId));
}
