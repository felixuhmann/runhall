import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { isPlanPause, requestContent, run as runContract, waitReason } from "@company/shared";
import { commandId, stoppedReceipt } from "../domain/computer.ts";
import { freeName } from "../domain/file.ts";
import { isForPerson, STOPPED, UNKNOWN } from "../domain/request.ts";
import { attachedIn, replyOf } from "../domain/run.ts";
import { stateOf } from "../domain/task.ts";
import { isOnDevice, isSamePayer } from "../domain/turn.ts";
import type { Question, Reports } from "../domain/task.ts";
import type { ThreadJob } from "../repositories/queue.ts";
import { isWaiting, OPEN } from "../repositories/run-records.ts";
import type { RunKey } from "../repositories/run-records.ts";
import type { WorkspaceRecords } from "../repositories/workspace-records.ts";
import { oldestCommand } from "./computer-client.ts";
import { enterAs } from "./gate.ts";
import { stopMacCalls } from "./mac-calls.ts";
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
              waitsFor: isWaiting(run, run.jobId) ? (thread.device?.name ?? null) : null,
              doing: draft?.doing ?? null,
              lookup: draft?.lookups.at(-1) ?? null,
              command: draft?.command?.command ?? null,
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

async function settleTask(records: WorkspaceRecords, conversationId: string) {
  const { tasks, runs, requests } = records;
  const edge = await tasks.of(conversationId);
  if (!edge || edge.endedAt) {
    return;
  }
  const latest = await runs.latest(conversationId);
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

export async function resultOfTask({ runs }: WorkspaceRecords, task: Task) {
  if (!task.conversationId) {
    return "The agent was deleted.";
  }
  if (!task.resultPosition) {
    return "";
  }
  const event = await runs.event(task.conversationId, task.resultPosition);
  if (event?.kind === "step") {
    return replyOf(event.content.messages).text;
  }
  return event?.kind === "stopped" ? event.content.text : "You can no longer read this task.";
}

/**
 * What the agent of a task attached until its result, as files of the thread that gets the result.
 * Stays empty when that thread's agent can no longer open the task.
 */
async function filesOfTask({ runs, files }: WorkspaceRecords, task: Task, conversationId: string) {
  const { conversationId: from, resultPosition } = task;
  if (!from || !resultPosition) {
    return [];
  }
  const saved = await runs.events(from);
  const attached = attachedIn(saved.filter(({ position }) => position < resultPosition));
  const taken = await files.names(conversationId);
  const sent = [];
  for (const file of attached) {
    const copy = { ...file, id: randomUUID(), name: freeName(file.name, taken) };
    if (await files.copy(file.id, copy, conversationId)) {
      taken.add(copy.name);
      sent.push(copy);
    }
  }
  return sent;
}

/**
 * What these tasks ask that whoever handed them over may answer, by the ID of the task. A person
 * decides about approvals, and answers what the agent asked them by name and what someone else would
 * pay for. A task further down asks its own caller. Needs the access of the caller, who hears nothing
 * of a task it can no longer open.
 */
export async function questionsOf(
  { requests, runs }: WorkspaceRecords,
  caller: string,
  group: Array<Task>,
) {
  const asked = new Map<string, Array<Question>>();
  const own = (await runs.thread(caller))?.model ?? null;
  for (const { id, state, waitingFor, conversationId } of group) {
    if (state === "waiting" && waitingFor === "request" && conversationId) {
      const open = (await requests.questions(conversationId)).flatMap((it) => {
        const shown = requestContent.parse(it.content);
        return shown.kind === "questions" && !isForPerson(it.input)
          ? [{ requestId: it.id, questions: shown.questions }]
          : [];
      });
      const thread = open.length > 0 && (await runs.thread(conversationId));
      if (thread && isSamePayer(own, thread.model)) {
        asked.set(id, open);
      }
    }
  }
  return asked;
}

/**
 * Why the plan or key of the caller does not work now, as one of these tasks found out: it was paused,
 * or its answer was the last one that got through.
 */
async function refusalIn({ runs }: WorkspaceRecords, caller: string, group: Array<Task>) {
  const own = (await runs.thread(caller))?.model;
  for (const { waitingFor, conversationId, resultPosition } of group) {
    if (!conversationId || !isOnDevice(own)) {
      continue;
    }
    const model = (await runs.thread(conversationId))?.model;
    if (!isOnDevice(model) || model.deviceId !== own.deviceId || model.harness !== own.harness) {
      continue;
    }
    const last = resultPosition === null ? null : await runs.event(conversationId, resultPosition);
    const reason =
      last?.kind === "step" && "refused" in last.content
        ? last.content.refused
        : waitReason.nullable().parse(waitingFor);
    if (isPlanPause(reason)) {
      return reason;
    }
  }
  return null;
}

/** Once no task of the group works. A question wakes the caller too, but only once. */
async function wake(
  records: WorkspaceRecords,
  conversationId: string,
  run: Latest,
  caller: string,
  group: Array<Task>,
) {
  const { tasks, runs } = records;
  const done = group.filter((task) => task.endedAt);
  if (group.some((task) => task.state === "working")) {
    return;
  }
  const asked = await questionsOf(records, conversationId, group);
  if (!done.length) {
    const told = asked.size > 0 && (await runs.questionsTold(conversationId));
    if (!told || [...asked.values()].flat().every(({ requestId }) => told.has(requestId))) {
      return;
    }
  }
  const content: Reports = {
    done: [],
    waiting: [],
    refused: await refusalIn(records, conversationId, group),
  };
  for (const task of group) {
    const named = { taskId: task.id, title: task.title, agent: task.agentId };
    if (task.state === "waiting") {
      content.waiting.push({
        ...named,
        agent: task.waitingAgentId ?? task.agentId,
        reason: waitReason.parse(task.waitingFor),
        questions: asked.get(task.id) ?? [],
      });
    } else {
      const state = task.conversationId && task.state === "complete" ? "complete" : "stopped";
      content.done.push({
        ...named,
        state,
        text: await resultOfTask(records, task),
        files: await filesOfTask(records, task, conversationId),
      });
    }
  }
  await tasks.report(done.map(({ id }) => id));
  // A new question can finish before this group arrives. Its request has its own five places.
  const source =
    run.id === caller || OPEN.includes(run.status) ? run : await runs.requestOf(caller);
  const handOffs = Math.max(
    source.handOffs,
    ...group.flatMap((it) => (it.endedAt || asked.has(it.id) ? it.handOffs : [])),
  );
  const event = { kind: "results" as const, content };
  if (OPEN.includes(run.status)) {
    await runs.setHandOffs(run.id, handOffs);
    await runs.append({ conversationId, runId: run.id }, event);
    return;
  }
  const thread = await runs.thread(conversationId);
  const [agent] = thread ? await records.agents.usable(thread.agent.id) : [];
  if (!agent) {
    throw new Problem("not_found");
  }
  const parent = await tasks.of(conversationId);
  // Until now the thread was at work, however long the tasks took.
  await records.threads.rest(conversationId, run.id);
  await runs.start(
    { userId: source.forId, version: agent.number },
    { conversationId, runId: randomUUID() },
    event,
    {
      requestId: source.requestId,
      handOffs,
      goesOnFrom: caller,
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

/**
 * Nobody decides any more, and a call that someone allowed does not run. Needs the lock on `run`.
 * The history says so, because the agent was told that both would come.
 */
async function closeRequests({ requests, runs }: WorkspaceRecords, run: RunKey) {
  const closed = await requests.close(run.conversationId);
  for (const { id, step, call, tool } of closed) {
    const content = { requestId: id, step, call, tool, because: "stopped" as const };
    await runs.append(run, { kind: "closed", content });
  }
  return closed.length > 0;
}

/**
 * An allowed call that Stop came before never runs, also not in a later run. Stop also ends the
 * command that the run waits for. Nobody knows what became of any other call that was sent, because
 * a stopped run might never get another worker to finish it.
 */
async function dropDueCalls(records: WorkspaceRecords, run: RunKey, awaited: Latest["awaited"]) {
  const { requests, runs } = records;
  for (const due of await requests.due(run.conversationId)) {
    const { id: requestId, step, call, toolCallId, tool, decidedBy: by } = due;
    const hasRun = (await runs.callState(run.conversationId, due, true)) === "sent";
    const ended = hasRun && awaited?.id === commandId(due) ? stoppedReceipt(awaited) : null;
    const output = ended ?? (hasRun ? UNKNOWN : STOPPED);
    if (by && (await requests.finish(requestId, output, ended !== null))) {
      const content = { requestId, step, call, toolCallId, tool, by, hasRun, output };
      await runs.append(run, { kind: "made", content });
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
 * ended by then.
 */
export async function stopTree(
  records: WorkspaceRecords,
  conversationId: string,
  expected?: string,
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
    const isClosed =
      (!runId || (edge !== null && !edge.endedAt)) && (await closeRequests(records, key));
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
