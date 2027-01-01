import { randomUUID } from "node:crypto";
import { requestContent, waitReason } from "@company/shared";
import type { Runtime } from "../../app/runtime.ts";
import { enterAs } from "../../database/gate.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { Problem } from "../../platform/problem.ts";
import type { ThreadJob } from "../../platform/queue.ts";
import { freeName } from "../files/files.rules.ts";
import { isForPerson } from "./requests.schemas.ts";
import { OPEN } from "./runs.rules.ts";
import type { Question, Reports } from "./tasks.schemas.ts";
import type { Task, Latest } from "./tasks.service.ts";
import { resultOfTask, transition } from "./tasks.service.ts";
import { attachedIn } from "./timeline.rules.ts";

/**
 * What the agent of a task attached until its result, as files of the thread that gets the result.
 * Stays empty when that thread's agent can no longer open the task.
 */
async function filesOfTask(
  { events, files }: WorkspaceRecords,
  task: Task,
  conversationId: string,
) {
  const { conversationId: from, resultPosition } = task;
  if (!from || !resultPosition) {
    return [];
  }
  const saved = await events.list(from);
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
 * decides about approvals, and answers what the agent asked them by name. A task further down asks its
 * own caller. Needs the access of the caller, who hears nothing of a task it can no longer open.
 */
export async function questionsOf({ requests, threads }: WorkspaceRecords, group: Array<Task>) {
  const asked = new Map<string, Array<Question>>();
  for (const { id, state, waitingFor, conversationId } of group) {
    if (state === "waiting" && waitingFor === "request" && conversationId) {
      const open = (await requests.questions(conversationId)).flatMap((it) => {
        const shown = requestContent.parse(it.content);
        return shown.kind === "questions" && !isForPerson(it.input)
          ? [{ requestId: it.id, questions: shown.questions }]
          : [];
      });
      if (open.length > 0 && (await threads.thread(conversationId))) {
        asked.set(id, open);
      }
    }
  }
  return asked;
}

/** Once no task of the group works. A question wakes the caller too, but only once. */
async function wake(
  records: WorkspaceRecords,
  conversationId: string,
  run: Latest,
  caller: string,
  group: Array<Task>,
) {
  const { tasks, runs, events, threads } = records;
  const done = group.filter((task) => task.endedAt);
  if (group.some((task) => task.state === "working")) {
    return;
  }
  const asked = await questionsOf(records, group);
  if (!done.length) {
    const told = asked.size > 0 && (await events.questionsTold(conversationId));
    if (!told || [...asked.values()].flat().every(({ requestId }) => told.has(requestId))) {
      return;
    }
  }
  const content: Reports = { done: [], waiting: [] };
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
    await events.append({ conversationId, runId: run.id }, event);
    return;
  }
  const thread = await threads.thread(conversationId);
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
    const { runs, events, tasks } = records;
    const run = await runs.hold(conversationId);
    if (!run) {
      return;
    }
    await transition(records, conversationId, async () => {
      const groups = Map.groupBy(await tasks.open(conversationId), (it) => it.callerRunId);
      let latest = run;
      for (const [caller, group] of groups) {
        // The next call in the same step may still add a sibling. The last receipt retries delivery.
        if (
          caller === run.id &&
          run.status === "running" &&
          (await events.pending(run.id)).length
        ) {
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
