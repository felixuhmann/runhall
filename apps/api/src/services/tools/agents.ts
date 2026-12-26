import { randomUUID } from "node:crypto";
import { z } from "zod";
import { jobOf } from "../../domain/agent.ts";
import { HAND_OFFS } from "../../domain/limits.ts";
import { partOf } from "../../domain/lookup.ts";
import { enterAs } from "../gate.ts";
import { resultOfTask, stopTree } from "../tasks.ts";
import { reads, writes } from "./tool.ts";
import type { RunContext } from "./tool.ts";

const offered = ({ agentId }: RunContext) => agentId !== null;

const listAgents = reads({
  offered,
  description: "Names, IDs and jobs of the agents you can hand work to.",
  input: z.object({}),
  run: ({ runtime, reader, job }) =>
    enterAs(runtime.database, job.workspaceId, reader, async ({ records }) =>
      (await records.agents.usable()).map(({ id, name, instructions }) => ({
        id,
        name,
        job: jobOf(instructions),
      })),
    ),
});

const assignment = z.object({
  agentId: z.uuid().optional(),
  title: z.string().trim().min(1).max(200),
  task: z.string().trim().min(1),
});
const delegate = writes({
  offered,
  description:
    "Hand over independent parts of a larger job, or ask an agent whose job fits. Omit agentId for a copy of yourself. Do a single part yourself unless asked to hand it over. Each task gets its own thread and sees none of this conversation. Give the goal, facts, IDs and what you want back. Send all tasks together. Finish your own part, say what you handed over and end your answer. The results come to you together. Do not check on them or send them again.",
  input: z.object({ tasks: z.array(assignment).min(1).max(10) }),
  run: async ({ records, job, reader, run, step, agentId: by }, input) => {
    const { conversationId: caller, runId } = job;
    if (!by) {
      return "Only an agent can hand work over.";
    }
    const privateTo = "userId" in reader ? reader.userId : reader.privateTo;
    const { tasks, runs } = records;
    const agents = await records.agents.usable();
    const receipts = [];
    const handOffs = run.handOffs + 1;
    for (const { agentId = by, title, task } of input.tasks) {
      const agent = agents.find((it) => it.id === agentId);
      if (!agent) {
        receipts.push(`Could not hand over "${title}". You cannot use that agent.`);
        continue;
      }
      const taskId = randomUUID();
      const conversationId = randomUUID();
      const reason =
        handOffs >= HAND_OFFS ? "too_many_hand_offs" : !agent.model ? "model_removed" : null;
      await tasks.create(
        {
          id: taskId,
          callerConversationId: caller,
          callerRunId: runId,
          agentId,
          title,
          conversationId,
          step,
          handOffs,
          ...(reason && { state: "waiting", waitingFor: reason, waitingAgentId: agentId }),
        },
        {
          id: conversationId,
          privateTo,
          agentId,
          agentKind: agent.kind,
          startedBy: by,
          connectionId: agent.connectionId,
          model: agent.model,
        },
      );
      const { requestId, forId } = run;
      await runs.start(
        { userId: forId, version: agent.number },
        { conversationId, runId: randomUUID() },
        {
          kind: "task",
          content: { taskId, title, text: task, by, for: forId, caller, copy: by === agentId },
        },
        { requestId, handOffs, group: requestId, ...(reason && { reason }) },
      );
      receipts.push(
        `Handed over task ${taskId} to ${agent.name}.${reason ? " Paused for a person." : ""}`,
      );
    }
    return (
      receipts.join("\n") +
      "\nRunhall will bring you the results. Do not send these tasks again. End your answer now."
    );
  },
});

const tasks = writes({
  offered,
  exclusive: ({ action }) => action === "stop",
  description:
    "List tasks you handed over in this thread, read a result that was cut, or stop a task that is no longer needed. Use taskId to read or stop. Do not use this to wait.",
  input: z.object({
    action: z.enum(["list", "read", "stop"]),
    taskId: z.uuid().optional(),
    from: z.int().nonnegative().optional(),
  }),
  run: async ({ records, job }, input) => {
    const own = await records.tasks.from(job.conversationId);
    if (input.action === "list") {
      return own.map(({ id, title, state, waitingFor }) => ({
        taskId: id,
        title,
        state,
        waitingFor,
      }));
    }
    const task = own.find(({ id }) => id === input.taskId);
    if (!task) {
      return "There is no task with that ID in this thread.";
    }
    if (input.action === "read") {
      return task.endedAt
        ? partOf(await resultOfTask(records, task), input.from)
        : "This task has not finished. End your answer now.";
    }
    if (!task.conversationId || task.endedAt) {
      return "This task already ended.";
    }
    await stopTree(records, task.conversationId);
    return "Stopped.";
  },
});

export const agentTools = { list_agents: listAgents, delegate, tasks };
