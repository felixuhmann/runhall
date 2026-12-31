import type { Mention, MentionChoice } from "@company/shared";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { enter } from "../../database/gate.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { Problem } from "../../platform/problem.ts";
import { jobOf } from "../agents/agents.rules.ts";

/** The sender and the agent handing over the work must both be able to use the target. */
async function targets(records: WorkspaceRecords, agentId: string) {
  const mine = await records.agents.usable();
  const agent = mine.find((it) => it.id === agentId);
  if (!agent) {
    throw new Problem("not_found");
  }
  if (agent.kind === "private") {
    return mine;
  }
  const theirs = await records.actingAs({ agentId }, () => records.agents.usable());
  return mine.filter((it) => theirs.some(({ id }) => it.id === id));
}

export function listMentions(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, agentId }: { workspaceId: string; agentId: string },
): Promise<Array<MentionChoice>> {
  return enter(database, { workspaceId, userId: actor.id, lock: "shared" }, async ({ records }) => {
    const agents = await targets(records, agentId);
    const members = [];
    if (agents.some((it) => it.id === agentId && it.kind === "public")) {
      for (const member of await records.members.list()) {
        if (await records.actingAs(member.userId, () => records.agents.canUse(agentId))) {
          members.push(member);
        }
      }
    }
    return [
      ...agents.map(({ id, name, face, instructions }) => ({
        kind: "agent" as const,
        id,
        name,
        face,
        job: jobOf(instructions),
      })),
      ...members.map(({ userId, user }) => ({
        kind: "person" as const,
        id: userId,
        name: user.name,
        email: user.email,
      })),
    ];
  });
}

export async function addressed(
  records: WorkspaceRecords,
  agentId: string,
  shared: boolean,
  text: string | null,
  mention: Mention | undefined,
) {
  if (!mention) {
    return [];
  }
  if (!text?.startsWith("@")) {
    throw new Problem("invalid");
  }
  if (mention.kind === "agent") {
    if (!(await targets(records, agentId)).some(({ id }) => id === mention.id)) {
      throw new Problem("not_found");
    }
    return [];
  }
  if (!shared) {
    throw new Problem("invalid");
  }
  const member = (await records.members.list()).find(({ userId }) => userId === mention.id);
  if (!member) {
    throw new Problem("not_found");
  }
  const isReader = await records.actingAs(mention.id, () => records.agents.canUse(agentId));
  if (!isReader) {
    throw new Problem("not_a_reader", { people: [member.user.name] });
  }
  return [mention.id];
}
