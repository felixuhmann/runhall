import { randomUUID } from "node:crypto";
import { decideInput, waitReason } from "@company/shared";
import { z } from "zod";
import { enterAs } from "../../../database/gate.ts";
import { handedOver } from "../../computers/receipts.text.ts";
import { bringFiles, fileIdOf } from "../../computers/tools/run-command.ts";
import { sendAsAgent } from "../../files/files.service.ts";
import { modelColumns } from "../../models/picked-model.rules.ts";
import { answersTo, carryOn } from "../../runs/decisions.service.ts";
import { HAND_OFFS } from "../../runs/limits.rules.ts";
import { isForPerson } from "../../runs/requests.text.ts";
import { questionsOf, resultOfTask, stopTree } from "../../runs/tasks.service.ts";
import { partOf } from "../../tools/results.text.ts";
import { isPlanOut, modelChooser, reads, workOf, works, writes } from "../../tools/tool.ts";
import type { Call, Outcome } from "../../tools/tool.ts";
import { jobOf } from "../agents.rules.ts";

const listAgents = reads({
  setting: null,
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
  files: handedOver,
});
const assignments = z.object({ tasks: z.array(assignment).min(1).max(10) });
type Assignments = z.infer<typeof assignments>;

/** Uses the agents as they are given and looks nothing up again. */
async function handOver(
  call: Call,
  input: Assignments,
  agents: Awaited<ReturnType<Call["records"]["agents"]["usable"]>>,
): Promise<Outcome> {
  if (await isPlanOut(call)) {
    const output =
      "Nothing was handed over, because the plan or key of the person stopped working. Hand it over again if it is still needed.";
    return { output, isDone: false };
  }
  const { records, job, reader, run, step, agentId: by } = call;
  const { conversationId: caller, runId } = job;
  const privateTo = "userId" in reader ? reader.userId : reader.privateTo;
  const { tasks, runs } = records;
  const modelFor = await modelChooser(call);
  const { routineId, personId } = await workOf(call);
  const receipts = [];
  let accepted = 0;
  const handOffs = run.handOffs + 1;
  for (const [index, { agentId = by, title, task, files: paths }] of input.tasks.entries()) {
    const agent = agents.find((it) => it.id === agentId);
    if (!agent) {
      receipts.push(
        `Could not hand over "${title}" to agent ${agentId}. You cannot use that agent.`,
      );
      continue;
    }
    const taskId = randomUUID();
    const conversationId = randomUUID();
    const model = modelFor(agent);
    const reason = handOffs > HAND_OFFS ? "too_many_hand_offs" : !model ? "model_removed" : null;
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
        ...(model && modelColumns(model)),
      },
    );
    const ids = paths.map((_, place) => fileIdOf(call, index, place));
    const files = await sendAsAgent(records, by, conversationId, ids);
    const { requestId } = run;
    await runs.start(
      { userId: personId, version: agent.number },
      { conversationId, runId: randomUUID() },
      {
        kind: "task",
        content: {
          taskId,
          title,
          text: task,
          by,
          for: personId,
          routineId,
          caller,
          copy: by === agentId,
          files,
        },
      },
      { requestId, handOffs, group: requestId, ...(reason && { reason }) },
    );
    if (!privateTo) {
      await records.threads.addOwner(conversationId, personId);
    }
    if (reason) {
      await records.threads.wake(caller);
    }
    accepted += 1;
    const pause =
      reason === "too_many_hand_offs"
        ? " Paused before starting because eight hand-offs have already run. A person can choose Continue."
        : reason === "model_removed"
          ? " Paused before starting because there is no model for it. A person needs to choose one."
          : "";
    receipts.push(`Handed over "${title}" to ${agent.name} (task ${taskId}).${pause}`);
  }
  const next = accepted
    ? "Runhall will bring you the results. Do not send these tasks again. Say what you handed over and end your answer."
    : "Nothing was handed over. Do what you can yourself and explain what you could not do.";
  return { output: [...receipts, next].join("\n"), isDone: accepted > 0 };
}

const delegate = writes({
  setting: {
    title: "Hand work to agents",
    about: "Gives parts of its work to other agents or to copies of itself.",
  },
  agentIds: ({ tasks }) => tasks.map(({ agentId }) => agentId ?? null),
  bring: (context, { tasks }) =>
    bringFiles(
      context,
      tasks.map(({ files }) => files),
    ),
  card: async (call, input) => {
    const { agentId: by } = call;
    const { tasks: wanted } = input;
    const usable = await call.records.agents.usable();
    const agents = new Map(usable.map((it) => [it.id, it.name]));
    const missing = wanted.flatMap(({ agentId }) =>
      agentId === undefined || agents.has(agentId) ? [] : [agentId],
    );
    if (missing.length > 0) {
      return `You cannot use agent ${missing.join(", ")}. Nothing was changed.`;
    }
    return {
      title: wanted.length === 1 ? "Hand over a task" : `Hand over ${wanted.length} tasks`,
      content: {
        kind: "fields",
        fields: wanted.map(({ agentId, title, task, files }) => ({
          name: `${title} · ${
            agentId === undefined || agentId === by
              ? "a copy of itself"
              : (agents.get(agentId) ?? agentId)
          }`,
          value:
            files.length === 0 ? task : `${task}\n\nFiles from its computer:\n${files.join("\n")}`,
        })),
      },
      run: () => handOver(call, input, usable),
    };
  },
  description:
    "Hand over independent parts of a larger job, or ask an agent whose job fits. Omit agentId for a copy of yourself. Do a single part yourself unless asked to hand it over. Each task gets its own thread and sees none of this conversation. Give the goal, facts, IDs and what you want back. The agent cannot open your computer, so list the files it needs in files, up to 10 of 25 MB each. A path starts in this thread's folder, like a command. Files that it attaches come back with its result. Send all tasks together. Finish your own part, say what you handed over and end your answer. The results come to you together. Do not check on them or send them again.",
  input: assignments,
  run: async (call, input) => handOver(call, input, await call.records.agents.usable()),
});

const { answers } = decideInput.options[0].shape;

/**
 * Only what a task asks while it works for this thread, because only then the card shows here too.
 * Needs the exclusive workspace lock, because it holds the run of another thread.
 */
async function answerTask(
  call: Call,
  own: Array<{ conversationId: string | null }>,
  { questionId, answers: given }: { questionId: string; answers: Array<string> },
) {
  const { records, run, job, agentId: by } = call;
  const found = await records.requests.find(questionId);
  if (
    !found ||
    !own.some(({ conversationId }) => conversationId === found.conversationId) ||
    !found.threads.some(({ conversationId }) => conversationId === job.conversationId) ||
    !(await records.runs.thread(found.conversationId))
  ) {
    return "None of your tasks asks a question with that ID.";
  }
  if (found.kind !== "question") {
    return "Only a person decides about that. Nothing was changed.";
  }
  if (isForPerson(found.input)) {
    return "The question is for a person by name, so only people answer it. Nothing was changed.";
  }
  if (await isPlanOut(call)) {
    return "Nothing was answered, because the plan or key of the person stopped working. Answer again if the question is still open.";
  }
  const answered = answersTo(found, given);
  if (!answered) {
    return "Give one answer for each question, in their order. Nothing was answered.";
  }
  const { saved, told } = answered;
  const { routineId, personId } = await workOf(call);
  const waits = await records.asThreadReader(found.conversationId, async () => {
    const latest = await records.runs.hold(found.conversationId);
    if (!latest || !(await records.requests.decide(questionId, by, saved))) {
      return null;
    }
    const handOffs = run.handOffs + 1;
    const words = { by, for: personId, routineId, decision: told };
    return carryOn(records, latest, found, { ...words, handOffs });
  });
  return waits === null
    ? "The question is closed already, because someone answered or stopped it. Your answer was not sent."
    : waits
      ? "Answered, but the task is paused until a person continues it. Its result comes to you by itself."
      : "Answered. The task goes on, and its result comes to you by itself. End your answer.";
}

/** What each action takes. A model gets one flat input, because some endpoints and tools take no other. */
const taskAction = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("list") }),
  z.strictObject({
    action: z.literal("read"),
    taskId: z.uuid(),
    from: z.int().nonnegative().optional(),
  }),
  z.strictObject({ action: z.literal("answer"), questionId: z.uuid(), answers }),
  z.strictObject({ action: z.literal("stop"), taskId: z.uuid() }),
]);
const taskInput = z.object({
  action: z.enum(["list", "read", "answer", "stop"]),
  taskId: z.uuid().optional().describe("For read and stop."),
  from: z.int().nonnegative().optional().describe("For read: the character to go on from."),
  questionId: z.uuid().optional().describe("For answer."),
  answers: answers.optional().describe("For answer: one for each of its questions."),
});

const tasks = works({
  exclusive: ({ action }) => action === "stop" || action === "answer",
  description:
    "List tasks you handed over in this thread, read a result that was cut, answer a question that a task asked, or stop a task that is no longer needed. Use taskId to read or stop. Use questionId to answer, with one answer for each of its questions. Answer only what you know, and leave the rest to the people, who see the question too. You cannot decide about an approval. A task you stop will not report back. Do not use this to wait.",
  input: taskInput,
  run: async (call, given) => {
    const { records, job } = call;
    const { data: input } = taskAction.safeParse(given);
    if (!input) {
      return "Nothing was done. list needs nothing else, read needs taskId and may have from, answer needs questionId and answers, and stop needs only taskId.";
    }
    const own = await records.tasks.from(job.conversationId);
    if (input.action === "list") {
      const asked = await questionsOf(records, own);
      return own.map(({ id, title, state, waitingFor }) => ({
        taskId: id,
        title,
        state,
        waitingFor: waitReason.nullable().parse(waitingFor),
        questions: (asked.get(id) ?? []).map(({ requestId, questions }) => ({
          questionId: requestId,
          questions,
        })),
      }));
    }
    if (input.action === "answer") {
      return answerTask(call, own, input);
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
    await records.tasks.report([task.id]);
    return "Stopped. This task will not report back.";
  },
});

export const agentTools = { list_agents: listAgents, delegate, tasks };
