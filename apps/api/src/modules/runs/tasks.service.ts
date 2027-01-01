import { isDeepStrictEqual } from "node:util";
import { run as runContract } from "@company/shared";
import type { WorkspaceRecords } from "../../database/records.ts";
import { isWaiting } from "./runs.rules.ts";
import { stateOf } from "./tasks.rules.ts";
import { replyOf } from "./timeline.rules.ts";

export type Task = Awaited<ReturnType<WorkspaceRecords["tasks"]["from"]>>[number];
export type Latest = NonNullable<Awaited<ReturnType<WorkspaceRecords["runs"]["hold"]>>>;

type Visible = Awaited<ReturnType<WorkspaceRecords["tasks"]["visible"]>>[number];

/** What its agent does now. */
function activityOf(thread: Visible["thread"]) {
  const run = thread?.runs[0];
  if (!run) {
    return null;
  }
  const draft = runContract.shape.draft.parse(run.draft);
  return {
    status: run.status,
    waitsFor: isWaiting(run, run.jobId) ? (thread.device?.name ?? null) : null,
    doing: draft?.doing ?? null,
    lookup: draft?.lookups.at(-1) ?? null,
    command: draft?.command?.command ?? null,
    writing: !!draft?.text,
  };
}

export async function visibleTasks({ tasks }: WorkspaceRecords, conversationId: string) {
  return (await tasks.visible(conversationId)).map((task) => {
    const { id, step, title, state, agentId, agent, thread, reportedAt, createdAt, endedAt } = task;
    return {
      id,
      step,
      title,
      state,
      agent: { id: agentId, name: agent.name, face: agent.face },
      conversationId: thread?.id ?? null,
      reason: task.conversationId ? task.waitingFor : "deleted",
      waitingOn: task.waitingOn,
      open: !reportedAt,
      since: createdAt.toISOString(),
      endedAt: endedAt?.toISOString() ?? null,
      activity: state === "working" ? activityOf(thread) : null,
    };
  });
}

/** Under the run lock. A task's last change and the job to tell its caller commit together. */
export async function transition<T>(
  records: WorkspaceRecords,
  conversationId: string,
  change: () => Promise<T>,
  changed?: (result: T) => boolean,
): Promise<T> {
  const result = await change();
  if (!changed || changed(result)) {
    await settleTask(records, conversationId);
  }
  return result;
}

async function settleTask(records: WorkspaceRecords, conversationId: string) {
  const { tasks, events, requests } = records;
  const edge = await tasks.of(conversationId);
  if (!edge || edge.endedAt) {
    return;
  }
  const latest = await events.latest(conversationId);
  if (!latest) {
    return;
  }
  const { run } = latest;
  const next = stateOf(
    run,
    edge.agentId,
    await tasks.open(conversationId),
    await requests.isOpen(conversationId),
  );
  if (
    edge.state === next.state &&
    isDeepStrictEqual(edge.waitingFor, next.waitingFor) &&
    edge.waitingAgentId === next.waitingAgentId
  ) {
    return;
  }
  const ended = next.state === "complete" || next.state === "stopped";
  await tasks.update(edge.id, {
    ...next,
    handOffs: run.handOffs,
    endedAt: ended ? new Date() : null,
    resultPosition: ended ? await tasks.lastReply(run.id) : null,
  });
  await tasks.notify(edge.callerConversationId);
}

export async function resultOfTask({ events }: WorkspaceRecords, task: Task) {
  if (!task.conversationId) {
    return "The agent was deleted.";
  }
  if (!task.resultPosition) {
    return "";
  }
  const event = await events.find(task.conversationId, task.resultPosition);
  if (event?.kind === "step") {
    return replyOf(event.content.messages).text;
  }
  return event?.kind === "stopped" ? event.content.text : "You can no longer read this task.";
}
