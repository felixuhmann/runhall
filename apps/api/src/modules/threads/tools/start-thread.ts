import { randomUUID } from "node:crypto";
import type { z } from "zod";
import { modelColumns } from "../../models/picked-model.rules.ts";
import { heldBy } from "../../runs/hand-over.rules.ts";
import { isPlanOut, modelChooser } from "../../runs/hand-over.service.ts";
import { prepared, refusal } from "../../tools/plan.ts";
import { workOf, writes } from "../../tools/tool.ts";
import type { Approvable, Call, Outcome } from "../../tools/tool.ts";
import { nameFrom } from "../threads.rules.ts";
import { startThreadTool } from "../threads.schemas.ts";
import type { ChangedThread } from "../threads.schemas.ts";
import { HELD, PLAN_OUT } from "../threads.text.ts";

async function prepareThread(
  call: Call,
  { agentId = call.agentId, text }: z.output<typeof startThreadTool.input>,
): Promise<Approvable | string> {
  const { records, reader, run, agentId: by } = call;
  const [agent] = await records.agents.usable(agentId);
  if (!agent) {
    return "You cannot use that agent. No thread was started.";
  }
  const { runs, threads } = records;
  const privateTo = "userId" in reader ? reader.userId : reader.privateTo;
  const start = async (): Promise<Outcome> => {
    if (await isPlanOut(call)) {
      return refusal(PLAN_OUT);
    }
    const model = (await modelChooser(call))(agent);
    const { routineId, personId } = await workOf(call);
    const [conversationId, runId] = [randomUUID(), randomUUID()];
    await threads.open({
      id: conversationId,
      privateTo,
      agentId: agent.id,
      agentKind: agent.kind,
      startedBy: by,
      ...(model && modelColumns(model)),
    });
    if (!privateTo) {
      await threads.addOwner(conversationId, personId);
    }
    const handOffs = run.handOffs + 1;
    const reason = heldBy(handOffs, !!model);
    await runs.start(
      { userId: personId, version: agent.number },
      { conversationId, runId },
      {
        kind: "question",
        content: {
          text,
          by,
          for: personId,
          routineId,
          delegateTo: null,
          skills: [],
          files: [],
        },
      },
      { requestId: runId, handOffs, ...(reason && { reason }) },
    );
    const output: ChangedThread = {
      thread: { id: conversationId, title: nameFrom(text), agentId: agent.id },
      text: reason
        ? `Started a thread with ${agent.name}, but ${HELD[reason]}. It is paused until a person continues it.`
        : `Started a thread with ${agent.name}. Its answer does not come back here.`,
    };
    return { output, isDone: true };
  };
  return {
    title: "Start a thread",
    content: {
      kind: "fields",
      fields: [
        { name: "Agent", value: agent.name },
        {
          name: "Who can open it",
          value: privateTo ? "Only you" : `Everyone who can use ${agent.name}`,
        },
        { name: "Message", value: text },
      ],
    },
    run: start,
  };
}

export const startThread = writes({
  setting: {
    title: "Start threads",
    about: "Starts a thread of its own with itself or another agent.",
  },
  agentIds: ({ agentId }) => [agentId ?? null],
  description:
    "Starts an independent thread that belongs to the person you work for. Use it only when they ask for a new thread. Omit agentId for a thread with yourself. Its agent sees nothing of this conversation, and its answer does not come back here. On a computer of that person it runs there too. For part of your own work, use delegate.",
  input: startThreadTool.input,
  ...prepared(prepareThread),
});
