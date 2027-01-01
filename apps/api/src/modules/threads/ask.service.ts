import { randomUUID } from "node:crypto";
import type { AskInput, Conversation } from "@company/shared";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { enter } from "../../database/gate.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { Problem } from "../../platform/problem.ts";
import { agentFor } from "../agents/agents.service.ts";
import { filesToSend } from "../files/files.service.ts";
import { findPlace, refuse } from "../models/open-model.service.ts";
import { handOff, isSameStart } from "./asked.rules.ts";
import { describe } from "./conversations.service.ts";
import { addressed } from "./mentions.service.ts";
import type { Target } from "./threads.rules.ts";

/** Whether a person can start these with a public or a private agent. */
export async function checkStarted(
  { skills }: WorkspaceRecords,
  skillIds: Array<string>,
  agent: { id: string; kind: "private" | "public" },
) {
  if (!(await skills.areInUse(skillIds, agent))) {
    throw new Problem("skill_gone");
  }
}

export async function ask(
  runtime: Runtime,
  actor: Actor,
  { workspaceId, conversationId }: Target,
  { agentId, shared, question, files, skills, model, mention }: AskInput,
): Promise<Conversation> {
  const { database } = runtime;
  const request = { userId: actor.id, workspaceId };
  const agent = await enter(database, { ...request, lock: "shared" }, (entry) =>
    agentFor(entry, agentId),
  );
  // An agent without a model says so. It never works on the default model instead.
  const found = await findPlace(runtime, { userId: actor.id }, workspaceId, model ?? agent.model, {
    // A thread that opens with words for a teammate keeps this model and asks it nothing.
    personId: mention?.kind === "person" ? null : actor.id,
    privateTo: shared ? null : actor.id,
    isKept: false,
  });
  await database.queue.ready();
  return enter(database, { ...request, lock: "shared" }, async (entry) => {
    const { records } = entry;
    const { runs } = records;
    const current = await agentFor(entry, agentId);
    if (shared && current.kind !== "public") {
      throw new Problem("invalid");
    }
    const recipients = await addressed(records, agentId, shared, question, mention);
    // The model has to come from the version that the run gets.
    const isMoved = !model && current.number !== agent.number;
    if ("refusal" in found || isMoved) {
      if ((await runs.list(conversationId)).length === 0) {
        throw refuse("refusal" in found ? found.refusal : "changed_elsewhere");
      }
    } else {
      if (skills.length > 0 && (await runs.list(conversationId)).length === 0) {
        await checkStarted(records, skills, { id: agentId, kind: current.kind });
      }
      const sent = await filesToSend(records, actor.id, conversationId, files);
      const isAsked = await runs.ask(
        { userId: actor.id, version: current.number },
        { conversationId, runId: randomUUID() },
        {
          agent: { id: agentId, kind: current.kind },
          isShared: shared,
          question,
          files: sent,
          delegateTo: handOff(mention),
          skillIds: skills,
          note: recipients.length > 0 ? { id: randomUUID(), to: recipients } : null,
          picked: found.ask.picked,
        },
      );
      if (!isAsked) {
        throw new Problem("model_removed");
      }
      await records.files.send(conversationId, sent);
    }
    const conversation = await describe(runtime.tools, records, conversationId);
    const same = { agentId, shared, question, files, mention };
    if (!isSameStart(conversation, actor.id, same)) {
      throw new Problem("already_created");
    }
    return conversation;
  });
}
