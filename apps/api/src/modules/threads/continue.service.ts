import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { isPlanPause, mayChangeModel } from "@company/shared";
import type { CompanyInput, Conversation, StopInput } from "@company/shared";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { enter } from "../../database/gate.ts";
import { isProblem, Problem } from "../../platform/problem.ts";
import { leaveDevice } from "../devices/calls.service.ts";
import { isOnDevice } from "../devices/devices.rules.ts";
import { openPlace, refuse } from "../models/open-model.service.ts";
import { stopTree } from "../runs/stop.service.ts";
import { transition } from "../runs/tasks.service.ts";
import { describe } from "./conversations.service.ts";
import { continuePaused } from "./say.service.ts";
import type { Target } from "./threads.rules.ts";

export function stopTask(
  { database, tools }: Runtime,
  actor: Actor,
  { workspaceId, conversationId, taskId }: Target & { taskId: string },
) {
  return enter(database, { userId: actor.id, workspaceId, lock: true }, async ({ records }) => {
    if (!(await records.threads.thread(conversationId))) {
      throw new Problem("not_found");
    }
    const edge = await records.tasks.find(taskId);
    if (edge?.callerConversationId === conversationId && edge.conversationId && !edge.endedAt) {
      await stopTree(records, edge.conversationId);
    }
    return describe(tools, records, conversationId);
  });
}

/**
 * Goes on with what waits for a person in a task or below it, for whoever can continue the thread
 * that handed the task over. They may not be able to open the thread that is paused, so each one
 * is continued as its own reader. A thread whose model was removed stays paused, because someone
 * has to pick another model there.
 */
export async function continueTask(
  runtime: Runtime,
  actor: Actor,
  { workspaceId, conversationId, taskId }: Target & { taskId: string },
) {
  const { database } = runtime;
  await database.queue.ready();
  return enter(database, { userId: actor.id, workspaceId, lock: "shared" }, async (entry) => {
    const { records } = entry;
    const { runs, events, tasks } = records;
    if (!(await records.threads.thread(conversationId))) {
      throw new Problem("not_found");
    }
    const edge = await tasks.find(taskId);
    const threads =
      edge?.callerConversationId === conversationId && edge.conversationId && !edge.endedAt
        ? [edge.conversationId]
        : [];
    const paused: Array<string> = [];
    for (const id of threads) {
      await records.asThreadReader(id, async () => {
        if ((await events.latest(id))?.run.status === "paused") {
          paused.push(id);
          return;
        }
        const below = await tasks.open(id);
        threads.push(
          ...below.flatMap((it) =>
            it.state === "waiting" && it.conversationId ? [it.conversationId] : [],
          ),
        );
      });
    }
    await records.turns.holdTree(conversationId);
    // An agent that writes into another thread holds two as well, in the same order. All locks on runs
    // come first, because whoever continues one also wakes the threads above it.
    const held = [];
    for (const id of paused.toSorted()) {
      const run = await records.asThreadReader(id, () => runs.hold(id));
      // A plan or key goes on only from its own thread, which says what another try may cost.
      if (run?.status === "paused" && !isPlanPause(run.reason)) {
        held.push({ id, run });
      }
    }
    for (const { id, run } of held) {
      const words = {
        id: randomUUID(),
        text: null,
        delegateTo: null,
        skillIds: [],
        by: actor.id,
        files: [],
      };
      await records.asThreadReader(id, async () => {
        try {
          await continuePaused(runtime, entry, id, run, words);
        } catch (error) {
          const thread = isProblem(error) && (await records.threads.thread(id));
          // A thread that paused for another reason keeps its model, so nobody can pick one there.
          const { model = null } = thread || {};
          if (!thread || (model && !isOnDevice(model) && !mayChangeModel(run.reason))) {
            throw error;
          }
          const blocked = { conversationId: id, agent: thread.agent.name };
          throw new Problem(error.code, { provider: error.provider, blocked });
        }
      });
    }
    return describe(runtime.tools, records, conversationId);
  });
}

/** The message of `continueOnCompany` in the shared endpoints says what this does. */
export async function continueOnCompany(
  runtime: Runtime,
  actor: Actor,
  { workspaceId, conversationId }: Target,
  { id, runId, claim, model }: CompanyInput,
): Promise<Conversation> {
  const { database } = runtime;
  const request = { userId: actor.id, workspaceId };
  await database.queue.ready();
  return enter(database, { ...request, lock: "shared" }, async (entry) => {
    const { records } = entry;
    const { runs, threads, events } = records;
    const run = await runs.hold(conversationId);
    const thread = await threads.thread(conversationId);
    if (!run || thread?.privateTo !== actor.id) {
      throw new Problem("not_found");
    }
    const content = { id, by: actor.id, from: { runId, claim }, picked: model };
    const said = await events.said(conversationId, id);
    if (said) {
      if (
        said.kind !== "company" ||
        !isDeepStrictEqual({ ...said.content, ...content }, said.content)
      ) {
        throw new Problem("already_created");
      }
      return describe(runtime.tools, records, conversationId);
    }
    if (
      run.id !== runId ||
      run.claim !== claim ||
      !(run.waitsForDevice || run.status === "paused") ||
      !isOnDevice(thread.model) ||
      thread.device === null
    ) {
      throw new Problem("changed_elsewhere");
    }
    const { forId, requestId, agentVersion: version } = run;
    const { privateTo, device } = thread;
    const found = await openPlace(runtime, entry, model, {
      personId: forId,
      privateTo,
      isKept: false,
    });
    if ("refusal" in found) {
      throw refuse(found.refusal);
    }
    await leaveDevice(records, { conversationId, runId });
    await runs.retire(runId);
    if (!(await threads.pickModel(conversationId, model))) {
      throw new Problem("model_removed");
    }
    const edge = await records.tasks.of(conversationId);
    const group = edge && !edge.endedAt ? requestId : undefined;
    const next = randomUUID();
    await transition(records, conversationId, () =>
      runs.start(
        { userId: forId, version },
        { conversationId, runId: next },
        { kind: "company", content: { ...content, device } },
        {
          requestId: group ?? next,
          handOffs: 0,
          goesOnFrom: runId,
          ...(group && { group }),
        },
      ),
    );
    return describe(runtime.tools, records, conversationId);
  });
}

export function stopRun(
  { database, tools }: Runtime,
  actor: Actor,
  { workspaceId, conversationId }: Target,
  { runId }: StopInput,
): Promise<Conversation> {
  return enter(database, { userId: actor.id, workspaceId, lock: true }, async ({ records }) => {
    await stopTree(records, conversationId, runId);
    return describe(tools, records, conversationId);
  });
}
