import { randomUUID } from "node:crypto";
import type { AgentInput, Lesson } from "@company/shared";
import { editable } from "../agents/agents.service.ts";
import type { AgentRow } from "../agents/agents.service.ts";
import { changeAgent } from "../agents/change.service.ts";
import { SkillError } from "../skills/files.rules.ts";
import type { Skill } from "../skills/markdown.rules.ts";
import type { NewVersion, Owner } from "../skills/skills.repository.ts";
import { held, isOwned } from "../skills/skills.service.ts";
import type { SkillRow } from "../skills/skills.service.ts";
import { saveVersion, versionOf } from "../skills/versions.service.ts";
import type { Call } from "../tools/tool.ts";

/** An agent in a thread, inside the transaction that also saves what comes of its call. */
type Learner = Pick<Call, "records" | "reader" | "job" | "agentId">;

/** Turns what is wrong with a text into an answer for the model. */
export async function orTell<Planned>(plan: () => Promise<Planned>): Promise<Planned | string> {
  try {
    return await plan();
  } catch (error) {
    if (error instanceof SkillError) {
      return `${error.message} Nothing changed.`;
    }
    throw error;
  }
}

/** On the card, so that people decide with that before them. */
export async function readersOf({ records: { agents }, job }: Learner, what: "skill" | "settings") {
  const agent = await agents.agentOf(job.runId);
  const isMine = what === "skill" && agent?.kind === "private";
  const value = isMine
    ? `Only ${agent.person}`
    : `Everyone who can use ${agent?.name ?? "this agent"}`;
  return { name: "Who can read it", value };
}

/** What a public agent learns is its own. A private one learns for the person it works for. */
const ownerOf = ({ reader, agentId }: Learner): Owner =>
  "userId" in reader ? { userId: reader.userId, agentId: null } : { userId: null, agentId };

/** The line in the thread. From here on, the steps count anew that lead to a look back. */
async function tell({ records: { events, lookBacks }, job }: Learner, lesson: Lesson) {
  await events.append(job, { kind: "learned", content: lesson });
  await lookBacks.markLookedBack(job.conversationId);
}

/** Returns false when the name is taken by now. */
export async function learnSkill(learner: Learner, version: NewVersion): Promise<boolean> {
  const { name, reason } = version;
  const skillId = randomUUID();
  const { skills } = learner.records;
  if (!(await skills.create(learner.agentId, skillId, ownerOf(learner), version))) {
    return false;
  }
  await tell(learner, {
    name,
    reason,
    change: { of: "skill", skillId, file: null, from: null, to: 1, isNew: true },
  });
  return true;
}

interface Improvement {
  /** Held until the transaction ends. */
  row: SkillRow;
  before: Skill;
  version: NewVersion;
  /** The file that changed. Null for the instructions. */
  file: string | null;
}

/**
 * Saves a better version of a skill that is the agent's own or its person's. One of the team stays as
 * it is and gets a changed copy. Returns false when the agent has such a copy by now.
 */
export async function improveSkill(
  learner: Learner,
  { row, before, version, file }: Improvement,
): Promise<boolean> {
  const { records, agentId } = learner;
  const { newest } = row;
  const author = { id: agentId };
  const learned = (skillId: string, from: number, isNew: boolean) =>
    tell(learner, {
      name: newest.name,
      reason: version.reason,
      change: { of: "skill", skillId, file, from, to: from + 1, isNew },
    });
  if (isOwned(row)) {
    await saveVersion(learner, author, row, version);
    await learned(row.id, newest.number, false);
    return true;
  }
  const skillId = randomUUID();
  const from = `Copied from ${newest.name}, version ${newest.number}`;
  const copy = versionOf(before, from, version.source);
  if (!(await records.skills.create(agentId, skillId, ownerOf(learner), copy))) {
    return false;
  }
  await saveVersion(learner, author, await held(learner, skillId), version);
  await learned(skillId, 1, true);
  return true;
}

/** With the right of the person who asked, and signed by the agent. */
const asEditor = <T>({ records, agentId }: Learner, askerId: string, work: () => Promise<T>) =>
  records.actingAs({ userId: askerId, actorId: agentId }, work);

/** The agent itself, held until the transaction ends. */
export const ownSettings = (learner: Learner, askerId: string): Promise<AgentRow> =>
  asEditor(learner, askerId, () => editable(learner, learner.agentId));

/** `row` comes from `ownSettings`. */
export async function changeOwnSettings(
  learner: Learner,
  askerId: string,
  row: AgentRow,
  input: AgentInput,
  reason: string,
) {
  const { records, agentId, job } = learner;
  const to = await asEditor(learner, askerId, async () => {
    await changeAgent(learner, agentId, row, input);
    return (await editable(learner, agentId)).newest.number;
  });
  const nameBefore = row.actor.name ?? "";
  const change = { of: "settings", nameBefore, from: row.newest.number, to } as const;
  await records.events.append(job, {
    kind: "learned",
    content: { name: input.name, reason, change },
  });
}
