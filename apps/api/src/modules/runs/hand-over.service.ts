import { randomUUID } from "node:crypto";
import { isOnDevice } from "../devices/devices.rules.ts";
import { fileIdOf } from "../files/files.rules.ts";
import { sendAsAgent } from "../files/files.service.ts";
import { modelColumns, pickedModel } from "../models/picked-model.rules.ts";
import { workOf } from "../tools/tool.ts";
import type { Call, Outcome } from "../tools/tool.ts";
import type { Assignments } from "./hand-over.schemas.ts";
import { handedOver, nextAfter, notUsable, PLAN_OUT } from "./hand-over.text.ts";
import type { Held } from "./hand-over.text.ts";
import { HAND_OFFS } from "./limits.rules.ts";

/** Why a task cannot start yet. */
function heldBy(handOffs: number, hasModel: boolean): Held | null {
  if (handOffs > HAND_OFFS) {
    return "too_many_hand_offs";
  }
  return hasModel ? null : "model_removed";
}

/** Uses the agents as they are given and looks nothing up again. */
export async function handOver(
  call: Call,
  input: Assignments,
  agents: Awaited<ReturnType<Call["records"]["agents"]["usable"]>>,
): Promise<Outcome> {
  if (await isPlanOut(call)) {
    return { output: PLAN_OUT, isDone: false };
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
      receipts.push(notUsable(title, agentId));
      continue;
    }
    const taskId = randomUUID();
    const conversationId = randomUUID();
    const model = modelFor(agent);
    const reason = heldBy(handOffs, model !== null);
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
    receipts.push(handedOver({ title, taskId }, agent.name, reason));
  }
  return { output: [...receipts, nextAfter(accepted)].join("\n"), isDone: accepted > 0 };
}

/**
 * Whether the plan or key has failed in the turn that makes this call. What starts or goes on because
 * of it would make another request there before its person says so.
 */
export const isPlanOut = async ({ records, reader, job }: Call) => {
  const personId = "userId" in reader ? reader.userId : reader.privateTo;
  return (
    personId !== null &&
    (await records.actingAs(personId, () => records.turns.refusal(job))) !== null
  );
};

/**
 * What the threads run on that this call starts. Work on a device stays on it, and other work has the
 * model of its agent. What has lost its model never moves to one that the workspace pays. The caller is
 * held, so this is what it runs on now, also when someone allowed the call later.
 */
export const modelChooser = async ({ records, job }: Call) => {
  const own = (await records.threads.thread(job.conversationId))?.model ?? null;
  return (agent: Parameters<typeof pickedModel>[0]) =>
    own && !isOnDevice(own) ? pickedModel(agent) : own;
};
