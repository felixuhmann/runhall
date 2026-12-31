import type { Conversation, Lesson } from "@company/shared";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { enter } from "../../database/gate.ts";
import type { Entry } from "../../database/gate.ts";
import { Problem } from "../../platform/problem.ts";
import { editable } from "../agents/agents.service.ts";
import { changeAgent } from "../agents/change.service.ts";
import { pickedModel } from "../models/picked-model.rules.ts";
import { archive, held, isOwned } from "../skills/skills.service.ts";
import { restore } from "../skills/versions.service.ts";
import { describe } from "../threads/conversations.service.ts";

/**
 * Takes back one lesson, as the person and through the services of the website. The thread is held,
 * so of two people who undo at once, the second finds that it is done. Whoever changed the text
 * since keeps what they wrote.
 */
export function undoLesson(
  { database, tools }: Runtime,
  actor: Actor,
  { workspaceId, conversationId }: { workspaceId: string; conversationId: string },
  position: number,
): Promise<Conversation> {
  return enter(database, { userId: actor.id, workspaceId, lock: "shared" }, async (entry) => {
    const { runs, events } = entry.records;
    const run = await runs.hold(conversationId);
    const event = await events.find(conversationId, position);
    if (!run || event?.kind !== "learned") {
      throw new Problem("not_found");
    }
    if (!(await events.isUndone(conversationId, position))) {
      const { name, change } = event.content;
      await (change.of === "skill"
        ? undoSkill(entry, actor, change)
        : undoSettings(entry, actor, conversationId, { name, change }));
      await events.append(
        { conversationId, runId: run.id },
        { kind: "undone", content: { lesson: position, by: actor.id, name } },
      );
    }
    return describe(tools, entry.records, conversationId);
  });
}

type ChangeOf<Of> = Extract<Lesson["change"], { of: Of }>;

async function undoSkill(
  entry: Entry,
  actor: Actor,
  { skillId, from, to, isNew }: ChangeOf<"skill">,
) {
  const row = await held(entry, skillId);
  // Once it is for the team, others rely on it too.
  if (row.newest.number !== to || !isOwned(row)) {
    throw new Problem("changed_elsewhere");
  }
  if (isNew || from === null) {
    await archive(entry, actor, row);
  } else {
    await restore(entry, actor, skillId, from, to);
  }
}

async function undoSettings(
  entry: Entry,
  actor: Actor,
  conversationId: string,
  { name, change: { nameBefore, from, to } }: { name: string; change: ChangeOf<"settings"> },
) {
  const { agents, threads } = entry.records;
  const agentId = (await threads.thread(conversationId))?.agent.id ?? "";
  const row = await editable(entry, agentId);
  if (row.newest.number !== to || row.actor.name !== name) {
    throw new Problem("changed_elsewhere");
  }
  const old = await agents.version(agentId, from);
  if (!old) {
    throw new Problem("not_found");
  }
  await changeAgent(entry, actor.id, row, {
    name: nameBefore,
    face: row.actor.face ?? "",
    instructions: old.instructions,
    skillIds: old.skillIds,
    model: pickedModel(row.newest),
  });
}
