import { randomUUID } from "node:crypto";
import type { z } from "zod";
import { bringFiles } from "../../files/computer-files.service.ts";
import { fileIdOf } from "../../files/files.rules.ts";
import { sendAsAgent } from "../../files/files.service.ts";
import { heldBy } from "../../runs/hand-over.rules.ts";
import { isPlanOut } from "../../runs/hand-over.service.ts";
import { OPEN } from "../../runs/runs.rules.ts";
import { transition } from "../../runs/tasks.service.ts";
import { prepared, refusal } from "../../tools/plan.ts";
import { workOf, writes } from "../../tools/tool.ts";
import type { Approvable, Call, Outcome } from "../../tools/tool.ts";
import { messageThreadTool } from "../threads.schemas.ts";
import type { ChangedThread } from "../threads.schemas.ts";
import { NO_THREAD, PLAN_OUT, toldIdle, toldOpen } from "../threads.text.ts";

type Input = z.output<typeof messageThreadTool.input>;

/** The thread that a message goes to, as it was looked up. */
interface Reached {
  thread: ChangedThread["thread"];
  agent: { name: string; number: number };
  latest: Call["run"];
  hasModel: boolean;
  /** The request of a task that has not ended. It keeps that one, because its places are counted by it. */
  group: string | null;
}

/** Leaves a note, or gives the agent work. Returns what the model hears. */
async function send(
  call: Call,
  { thread: { id: threadId }, agent, latest, hasModel, group }: Reached,
  { text, wake, files }: Input,
): Promise<string> {
  const { records, run, agentId: by } = call;
  const { runs, events, threads } = records;
  const thread = { conversationId: threadId, runId: latest.id };
  const ids = files.map((_, index) => fileIdOf(call, 0, index));
  const sent = await sendAsAgent(records, by, threadId, ids);
  const { routineId, personId } = await workOf(call);
  const said = { id: randomUUID(), text, by, for: personId, files: sent };
  if (!wake) {
    await events.addNote(thread, { ...said, to: [] });
    return "Left as a note. Nothing starts.";
  }
  const work = { ...said, routineId, delegateTo: null };
  const handOffs = run.handOffs + 1;
  if (OPEN.includes(latest.status)) {
    await runs.setHandOffs(latest.id, Math.max(latest.handOffs, handOffs));
    await runs.addMessage(thread, { ...work, skillIds: [] });
    return toldOpen(agent.name, latest.status, handOffs);
  }
  const reason = heldBy(handOffs, hasModel);
  await transition(records, threadId, () =>
    runs.start(
      { userId: personId, version: agent.number },
      { conversationId: threadId, runId: randomUUID() },
      { kind: "question", content: { ...work, skills: [] } },
      {
        requestId: group ?? run.requestId,
        handOffs,
        ...(group && { group }),
        ...(reason && { reason }),
      },
    ),
  );
  if (reason) {
    await threads.wake(threadId);
  }
  return toldIdle(agent.name, reason);
}

/**
 * Everything is looked up here, for the card and for the call. The card leaves out whether the agent
 * works right now, because that is no reason to ask again.
 */
async function prepareMessage(call: Call, input: Input): Promise<Approvable | string> {
  const { records, job } = call;
  const { threadId, text, wake, files } = input;
  if (threadId === job.conversationId) {
    return "This is your own thread. Just answer.";
  }
  const { search, runs, threads, tasks, agents } = records;
  const found = await search.threadFrom(job.conversationId, threadId);
  // The call already holds it, so it stays as it is here.
  const latest = found && (await runs.hold(threadId));
  const [agent] = found ? await agents.usable(found.agent.id) : [];
  if (!found || !latest || !agent) {
    return NO_THREAD;
  }
  const edge = await tasks.of(threadId);
  if (files.length > 0 && edge?.callerConversationId !== job.conversationId) {
    return "Files can only go to a task that you handed over in this thread. Nothing was sent.";
  }
  const reached: Reached = {
    thread: { id: threadId, title: found.title, agentId: agent.id },
    agent,
    latest,
    hasModel: !!(await threads.thread(threadId))?.model,
    group: edge && !edge.endedAt ? latest.requestId : null,
  };
  return {
    title: wake ? "Write to an agent in its thread" : "Leave a note in a thread",
    content: {
      kind: "fields",
      fields: [
        { name: "Thread", value: found.title },
        { name: "What it starts", value: wake ? `${agent.name} works on it` : "Nothing" },
        { name: "Message", value: text },
        ...(files.length > 0 ? [{ name: "Files from its computer", value: files.join("\n") }] : []),
      ],
    },
    run: async (): Promise<Outcome> => {
      if (wake && (await isPlanOut(call))) {
        return refusal(PLAN_OUT);
      }
      const output: ChangedThread = {
        thread: reached.thread,
        text: await send(call, reached, input),
      };
      return { output, isDone: true };
    },
  };
}

export const messageThread = writes({
  setting: {
    title: "Write into threads",
    about: "Gives the agent of another thread something to do, or leaves a note there.",
  },
  into: ({ threadId }) => threadId,
  description:
    "Writes into another thread under your name. wake true gives its agent something to do: it starts, or reads this in its next step, on the model of that thread. wake false leaves a note that starts nothing, for news, reports and thanks. No answer comes back here. For work whose result you need, use delegate. The agent there sees nothing of this conversation, so write a message that stands alone. To a task that you handed over in this thread, files adds files from your computer, by their paths.",
  input: messageThreadTool.input,
  bring: (context, { files }) => bringFiles(context, [files]),
  ...prepared(prepareMessage),
});
