import { randomUUID } from "node:crypto";
import { pauseReason, run as runContract } from "@company/shared";
import { replyOf } from "../domain/run.ts";
import { stateOf } from "../domain/task.ts";
import type { Reports } from "../domain/task.ts";
import type { ThreadJob } from "../repositories/queue.ts";
import { OPEN } from "../repositories/run-records.ts";
import type { WorkspaceRecords } from "../repositories/workspace-records.ts";
import { enterAs } from "./gate.ts";
import { Problem } from "./problem.ts";
import type { Runtime } from "./runtime.ts";

type Task = Awaited<ReturnType<WorkspaceRecords["tasks"]["from"]>>[number];
type Latest = NonNullable<Awaited<ReturnType<WorkspaceRecords["runs"]["hold"]>>>;

export async function visibleTasks({ tasks }: WorkspaceRecords, conversationId: string) {
  return (await tasks.visible(conversationId)).map((task) => {
    const { id, step, title, state, agentId, agent, thread, reportedAt, createdAt, endedAt } = task;
    const run = thread?.runs[0];
    const draft = run && runContract.shape.draft.parse(run.draft);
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
      activity:
        state === "working" && run
          ? {
              status: run.status,
              doing: draft?.doing ?? null,
              lookup: draft?.lookups.at(-1) ?? null,
              writing: !!draft?.text,
            }
          : null,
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

async function settleTask({ tasks, runs }: WorkspaceRecords, conversationId: string) {
  const edge = await tasks.of(conversationId);
  if (!edge || edge.endedAt) {
    return;
  }
  const latest = await runs.latest(conversationId);
  if (!latest) {
    return;
  }
  const { run } = latest;
  const next = stateOf(run, edge.agentId, await tasks.open(conversationId));
  if (
    edge.state === next.state &&
    edge.waitingFor === next.waitingFor &&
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

export async function resultOfTask({ runs }: WorkspaceRecords, task: Task) {
  if (!task.conversationId) {
    return "The agent was deleted.";
  }
  if (!task.resultPosition) {
    return "";
  }
  const event = await runs.event(task.conversationId, task.resultPosition, null);
  if (event?.kind === "step") {
    return replyOf(event.content.messages).text;
  }
  return event?.kind === "stopped" ? event.content.text : "You can no longer read this task.";
}

async function wake(
  records: WorkspaceRecords,
  conversationId: string,
  run: Latest,
  caller: string,
  group: Array<Task>,
) {
  const { tasks, runs } = records;
  const done = group.filter((task) => task.endedAt);
  if (!done.length || group.some((task) => task.state === "working")) {
    return;
  }
  const content: Reports = { done: [], waiting: [] };
  for (const task of group) {
    const named = { taskId: task.id, title: task.title, agent: task.agentId };
    if (task.state === "waiting") {
      content.waiting.push({
        ...named,
        agent: task.waitingAgentId ?? task.agentId,
        reason: pauseReason.parse(task.waitingFor),
      });
    } else {
      const state = task.conversationId && task.state === "complete" ? "complete" : "stopped";
      content.done.push({ ...named, state, text: await resultOfTask(records, task) });
    }
  }
  await tasks.report(done.map(({ id }) => id));
  // A new question can finish before this group arrives. Its request has its own five places.
  const source =
    run.id === caller || OPEN.includes(run.status) ? run : await runs.requestOf(caller);
  const handOffs = Math.max(source.handOffs, ...done.map((it) => it.handOffs));
  const event = { kind: "results" as const, content };
  if (OPEN.includes(run.status)) {
    await runs.setHandOffs(run.id, handOffs);
    await runs.append({ conversationId, runId: run.id }, event);
    return;
  }
  const thread = await runs.thread(conversationId);
  const [agent] = thread?.agent ? await records.agents.usable(thread.agent.id) : [];
  if (!agent) {
    throw new Problem("not_found");
  }
  const parent = await tasks.of(conversationId);
  await runs.start(
    { userId: source.forId, version: agent.number },
    { conversationId, runId: randomUUID() },
    event,
    {
      requestId: source.requestId,
      handOffs,
      ...(parent && !parent.endedAt && { group: source.requestId }),
    },
  );
}

/**
 * The last child's job sees all its siblings. Deliveries and people take the same caller lock, so
 * only one sees unreported answers, and it appends them before another run can end or begin.
 */
export async function deliver({ database }: Runtime, { workspaceId, conversationId }: ThreadJob) {
  const reader = await database.threadReader(workspaceId, conversationId);
  if (!reader) {
    return;
  }
  await enterAs(database, workspaceId, reader, async ({ records }) => {
    const { runs, tasks } = records;
    const run = await runs.hold(conversationId);
    if (!run) {
      return;
    }
    await transition(records, conversationId, async () => {
      const groups = Map.groupBy(await tasks.open(conversationId), (it) => it.callerRunId);
      let latest = run;
      for (const [caller, group] of groups) {
        // The next call in the same step may still add a sibling. The last receipt retries delivery.
        if (caller === run.id && run.status === "running" && (await runs.pending(run.id)).length) {
          continue;
        }
        await wake(records, conversationId, latest, caller, group);
        if (groups.size > 1) {
          latest = (await runs.hold(conversationId)) ?? latest;
        }
      }
    });
  });
}

/** Needs the exclusive workspace lock. No descendant can start a task or wake while we walk down. */
export async function stopTree(
  records: WorkspaceRecords,
  conversationId: string,
  expected?: string,
) {
  const { runs, tasks } = records;
  const stop = async (id: string, runId?: string) => {
    const run = await runs.hold(id);
    if (!run || (runId && run.id !== runId)) {
      return [];
    }
    const children = await tasks.stop(id);
    const finished = await tasks.open(id);
    await tasks.report(finished.map((it) => it.id));
    await transition(records, id, () =>
      runs.stop(
        { conversationId: id, runId: run.id },
        children.length || finished.length ? [...OPEN, "complete"] : OPEN,
      ),
    );
    return children.flatMap((it) => it.conversationId ?? []);
  };
  const threads = expected ? await stop(conversationId, expected) : [conversationId];
  for (const child of threads) {
    await records.asThreadReader(child, async () => {
      threads.push(...(await stop(child)));
    });
  }
}
